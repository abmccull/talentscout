"""Carry Unix depots through GitHub artifacts and verify Steam depot inventories."""

import hashlib
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import shutil
import sys
import tarfile


APP = "TalentScout.app"
DEPOTS = {
    "steam-windows": "dist/win-unpacked",
    "steam-macos": "steam-stage/macos",
    "steam-linux": "dist/linux-unpacked",
}


def validate_target(bundle, link):
    target = os.readlink(link).replace(os.sep, "/")
    if PureWindowsPath(target).drive or target.startswith("/") or "\\" in target:
        raise ValueError(f"Expected relative framework link at {link.name}")
    if not Path(os.path.normpath(link.parent / target)).is_relative_to(bundle):
        raise ValueError(f"Framework link left its application at {link.name}")
    if not link.resolve(strict=True).is_relative_to(bundle.resolve(strict=True)):
        raise ValueError(f"Framework link left its application at {link.name}")
    return target


def pack(bundle, archive, root_name):
    if bundle.name != root_name or bundle.is_symlink() or not bundle.is_dir():
        raise ValueError(f"Expected the {root_name} directory")
    with tarfile.open(archive, "x:gz", compresslevel=6, dereference=False) as output:
        for path in [bundle, *sorted(bundle.rglob("*"))]:
            name = path.relative_to(bundle.parent).as_posix()
            info = output.gettarinfo(str(path), name)
            if path.is_symlink():
                if root_name != APP:
                    raise ValueError(f"Unexpected depot link: {name}")
                info.linkname = validate_target(bundle, path)
            elif path.is_file():
                # Preserve hard-linked files as independent ordinary files on transport.
                info.type, info.linkname, info.size = tarfile.REGTYPE, "", path.stat().st_size
                with path.open("rb") as data:
                    output.addfile(info, data)
                continue
            elif not path.is_dir():
                raise ValueError(f"Unsupported bundle member: {name}")
            output.addfile(info)


def unpack(archive, destination, root_name):
    if destination.is_symlink() or (not destination.is_absolute()
            and destination.resolve() != Path.cwd().resolve() / destination):
        raise ValueError("The depot destination must not contain a linked directory")
    destination = destination.resolve()
    if (destination / root_name).exists() or (destination / root_name).is_symlink():
        raise ValueError(f"The destination already contains {root_name}")
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:gz") as source:
        members = source.getmembers()
        names = {}
        for member in members:
            name = PurePosixPath(member.name)
            if (not name.parts or name.parts[0] != root_name or name.as_posix() != member.name
                    or ".." in name.parts or "\\" in member.name or ":" in member.name):
                raise ValueError("Unexpected depot archive path")
            if name in names or not (member.isdir() or member.isfile() or member.issym()):
                raise ValueError(f"Duplicate or unsupported member: {name}")
            if member.issym() and (root_name != APP or not member.linkname or "\\" in member.linkname
                    or PureWindowsPath(member.linkname).drive or member.linkname.startswith("/")):
                raise ValueError(f"Expected relative framework link at {name}")
            if member.issym() and not Path(os.path.normpath((destination / member.name).parent / member.linkname)).is_relative_to(destination / APP):
                raise ValueError(f"Framework link left its application at {name}")
            names[name] = member
        if PurePosixPath(root_name) not in names or not names[PurePosixPath(root_name)].isdir():
            raise ValueError("Missing application root directory")
        for name in names:
            if any(parent in names and not names[parent].isdir() for parent in name.parents):
                raise ValueError(f"Expected ordinary parent directories for {name}")
        # Materialize links only after all ordinary files. Keep executable bits and
        # discard archive ownership and privileged mode bits.
        regular = [member for member in members if not member.issym()]
        for member in regular:
            path = destination / member.name
            if member.isdir():
                path.mkdir(parents=True, exist_ok=True)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                with source.extractfile(member) as data, path.open("xb") as output:
                    shutil.copyfileobj(data, output)
                path.chmod(member.mode & 0o777)
        for member in members:
            if member.issym():
                path = destination / member.name
                path.parent.mkdir(parents=True, exist_ok=True)
                target = Path(member.linkname)
                path.symlink_to(target, target_is_directory=(path.parent / target).is_dir())
        for member in members:
            if member.issym():
                validate_target(destination / APP, destination / member.name)
        for member in reversed(regular):
            if member.isdir():
                (destination / member.name).chmod(member.mode & 0o777)


def inventory(root, commit):
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError("Expected an immutable candidate commit")
    depots = []
    for name, relative in DEPOTS.items():
        depot = root / relative
        if depot.is_symlink() or not depot.is_dir() or depot.resolve() != root.resolve() / relative:
            raise ValueError(f"Missing or linked depot root: {relative}")
        app = depot / APP
        if name == "steam-macos" and (app.is_symlink() or not app.is_dir() or list(depot.iterdir()) != [app]):
            raise ValueError("Expected a single macOS application bundle")
        files = []
        for path in sorted(depot.rglob("*")):
            entry = {"path": path.relative_to(root).as_posix()}
            if path.is_symlink():
                if name != "steam-macos" or not path.is_relative_to(app):
                    raise ValueError(f"Unexpected depot link: {path.name}")
                entry.update(type="symlink", target=validate_target(app, path))
            elif path.is_dir():
                continue
            elif path.is_file():
                with path.open("rb") as data:
                    entry.update(type="file", bytes=path.stat().st_size, sha256=hashlib.file_digest(data, "sha256").hexdigest())
                if name in ("steam-macos", "steam-linux"):
                    entry["mode"] = path.stat().st_mode & 0o777
            else:
                raise ValueError(f"Unsupported depot member: {path.name}")
            files.append(entry)
        if not files:
            raise ValueError(f"Empty depot: {relative}")
        depots.append({"artifactName": name, "rootPath": relative, "files": files})
    return {"schemaVersion": 2, "candidateCommitSha": commit, "depots": depots}


def main(operation, *args):
    if operation in ("pack", "pack-linux"):
        pack(*map(Path, args), root_name=APP if operation == "pack" else "linux-unpacked")
    elif operation in ("unpack", "unpack-linux"):
        unpack(*map(Path, args), root_name=APP if operation == "unpack" else "linux-unpacked")
    elif operation in ("inventory", "verify"):
        root, path, commit = Path(args[0]), Path(args[1]), args[2]
        actual = inventory(root, commit)
        if operation == "inventory":
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(actual, indent=2) + "\n", encoding="utf-8")
        elif json.loads(path.read_text(encoding="utf-8")) != actual:
            raise ValueError("Steam depots differ from the accepted candidate inventory")
    else:
        raise ValueError("Expected pack, unpack, inventory or verify")


if __name__ == "__main__":
    main(*sys.argv[1:])
