import type { SaveConflict } from "@/lib/saveProvider";
import type { SaveUnavailableNotice } from "@/lib/db";

export function unavailableSaveLabel(notice: SaveUnavailableNotice) {
  if (notice.reason === "future-version") return "Update required";
  return notice.reason === "incompatible-schema" ? "Earlier build" : "Damaged";
}

export function saveConflictCopy({ local, cloud }: SaveConflict, cloudName: string) {
  if (cloud.digest === "empty") {
    return {
      description: "This Steam account has an empty slot. You can upload the save from this device or move it to local Recovery.",
      keep: "Upload to Steam",
      useCloud: "Move to Recovery",
    };
  }
  let description = "Choose the career to keep. You can restore the other version from Recovery on this device.";
  if (local.deleted && cloud.deleted) description = "Both changes remove this career. Confirm a deletion to finish syncing.";
  else if (local.deleted || cloud.deleted) description = "Choose whether to keep or remove this career. If you remove it, you can restore the reviewed save from Recovery on this device.";
  return {
    description,
    keep: local.deleted ? "Confirm deletion" : local.steamDigest ? "Keep first version" : "Keep Local",
    useCloud: cloud.deleted ? "Confirm cloud deletion" : `Use ${cloudName}`,
  };
}
