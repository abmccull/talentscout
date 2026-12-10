import { pendingVisualDNA, portraitCheckpoint, sameDNA, withVisualIdentity } from "./identity";
import { canonicalPlayers, portraitDisplayName, validatePortraitState } from "./state";
import type { CatalogEntry, GameDate, PlayerPortraitState, PlayerVisualIdentity, PortraitCatalog, PortraitPlayer, PortraitReservation, PortraitResolution, PortraitWorld, VisibilityReason, VisualDNA } from "./types";

function affinity(dna: VisualDNA, entry: CatalogEntry): number {
  // Preference only. Authored catalog adoption is not exact generated DNA fidelity.
  return Number(dna.skinTone === entry.anchors.skinTone) * 8
    + Number(dna.hairTexture === entry.anchors.hairTexture) * 4
    + Number(dna.hairColor === entry.anchors.hairColor) * 2
    + Number(dna.faceShape === entry.anchors.faceShape);
}
function choose(reservation: PortraitReservation, ledger: PlayerPortraitState, catalog: PortraitCatalog): CatalogEntry | undefined {
  const identity = reservation.identity;
  let dna: VisualDNA | undefined;
  let best: CatalogEntry | undefined;
  let bestScore = -1;
  for (const entry of catalog.values()) {
    if (entry.allocationAllowed === false || ledger.faceOwners[entry.canonicalFaceSha256]) continue;
    const targeted = entry.provenance === "identity-generated";
    if (targeted && (entry.targetIdentityId !== identity.identityId || entry.targetSeed !== identity.seed)) continue;
    dna ??= pendingVisualDNA(identity);
    if (targeted && !sameDNA(entry.anchors, dna)) continue;
    const score = targeted ? Number.POSITIVE_INFINITY : affinity(dna, entry);
    if (!best || score > bestScore || (score === bestScore && entry.lineageId.localeCompare(best.lineageId) < 0)) {
      best = entry;
      bestScore = score;
    }
  }
  return best;
}
export const RECYCLED_PORTRAIT_MIN_RETIRED_SEASONS = 10;

function collectProtectedPortraitPlayerIds(world: PortraitWorld | undefined): Set<string> {
  const protectedIds = new Set<string>();
  if (!world) return protectedIds;
  for (const id of Object.keys(world.players ?? {})) protectedIds.add(id);
  for (const u of Object.values(world.unsignedYouth ?? {})) protectedIds.add(u.player.id);
  for (const a of world.alumniRecords ?? []) protectedIds.add(a.playerId);
  const archiveRecords = world.careerStoryArchive?.records;
  const recordList = Array.isArray(archiveRecords)
    ? archiveRecords
    : Object.values(archiveRecords ?? {});
  for (const r of recordList) {
    if (r?.playerId) protectedIds.add(r.playerId);
  }
  return protectedIds;
}

/**
 * Only invoked when all unique catalog faces are claimed. Picks the oldest
 * long-retired (>= 10 seasons), non-alumni, non-archived face without modifying
 * immutable faceOwners tombstones or existing player bindings.
 */
export function chooseRecyclableRetiredEntry(
  reservation: PortraitReservation,
  ledger: PlayerPortraitState,
  catalog: PortraitCatalog,
  currentSeason: number,
  world?: PortraitWorld,
): { entry: CatalogEntry; recycledFromSeason: number } | undefined {
  const protectedIds = collectProtectedPortraitPlayerIds(world);
  const alreadyRecycledLineages = new Set<string>();
  for (const res of Object.values(ledger.reservations)) {
    if (res.recycledFallback) alreadyRecycledLineages.add(res.recycledFallback.lineageId);
  }

  const dna = pendingVisualDNA(reservation.identity);
  let best: { entry: CatalogEntry; recycledFromSeason: number; score: number } | undefined;

  for (const existing of Object.values(ledger.reservations)) {
    if (!existing.binding) continue;
    if (existing.identity.identityId === reservation.identity.identityId) continue;
    if (protectedIds.has(existing.playerId)) continue;
    const seasonsSinceSeen = currentSeason - existing.firstSeen.season;
    if (seasonsSinceSeen < RECYCLED_PORTRAIT_MIN_RETIRED_SEASONS) continue;
    if (alreadyRecycledLineages.has(existing.binding.lineageId)) continue;

    const entry = catalog.get(existing.binding.lineageId);
    if (!entry || entry.allocationAllowed === false || entry.provenance === "identity-generated") continue;

    const score = seasonsSinceSeen * 2 + affinity(dna, entry);
    if (
      !best
      || score > best.score
      || (score === best.score && entry.lineageId.localeCompare(best.entry.lineageId) < 0)
    ) {
      best = { entry, recycledFromSeason: existing.firstSeen.season, score };
    }
  }
  return best ? { entry: best.entry, recycledFromSeason: best.recycledFromSeason } : undefined;
}

function bind(
  ledger: PlayerPortraitState,
  reservation: PortraitReservation,
  catalog: PortraitCatalog,
  recycleContext?: { currentSeason: number; world?: PortraitWorld },
): void {
  if (reservation.binding) return;
  const entry = choose(reservation, ledger, catalog);
  if (entry) {
    reservation.binding = {
      lineageId: entry.lineageId, packId: entry.packId, revision: entry.revision,
      canonicalFaceSha256: entry.canonicalFaceSha256,
      provenance: entry.provenance === "identity-generated" ? "identity-generated" : "catalog-adopted",
      anchors: structuredClone(entry.anchors),
    };
    ledger.faceOwners[entry.canonicalFaceSha256] = reservation.identity.identityId;
    return;
  }
  if (!reservation.recycledFallback && recycleContext) {
    const recycled = chooseRecyclableRetiredEntry(
      reservation,
      ledger,
      catalog,
      recycleContext.currentSeason,
      recycleContext.world,
    );
    if (recycled) {
      reservation.recycledFallback = {
        lineageId: recycled.entry.lineageId,
        packId: recycled.entry.packId,
        revision: recycled.entry.revision,
        recycledFromSeason: recycled.recycledFromSeason,
      };
    }
  }
}
/** Called by domain visibility actions, never by image render or asset loading. */
export function revealPortraits<T extends PortraitWorld>(
  source: T, playerIdsInPriorityOrder: readonly string[], date: GameDate,
  reason: VisibilityReason, catalog: PortraitCatalog,
  visiblePlayerSnapshots: readonly PortraitPlayer[] = [],
): T & { playerPortraits: PlayerPortraitState } {
  if (!Number.isInteger(date.season) || date.season < 1 || !Number.isInteger(date.week) || date.week < 1) throw new Error("Invalid game date");
  const world = { ...source, playerPortraits: validatePortraitState(source.playerPortraits) };
  for (const playerId of new Set(playerIdsInPriorityOrder)) {
    const player = world.players[playerId] ?? world.retiredPlayers?.[playerId]
      ?? world.unsignedYouth?.[playerId]?.player
      ?? Object.values(world.unsignedYouth ?? {}).find((youth) => youth.player.id === playerId)?.player
      ?? visiblePlayerSnapshots.find((snapshot) => snapshot.id === playerId);
    const archived = world.playerPortraits.reservations["person:v1:" + playerId];
    const identity = player ? withVisualIdentity(player).visualIdentity : archived?.identity;
    if (!identity) continue;
    const reservation = archived ?? {
      identity: structuredClone(identity), playerId, firstSeen: { ...date }, firstSeenAge: player?.age, reason,
    };
    const displayName = portraitDisplayName(player);
    if (!reservation.displayName && displayName) {
      reservation.displayName = displayName;
    }
    world.playerPortraits.reservations[identity.identityId] = reservation;
    bind(world.playerPortraits, reservation, catalog, { currentSeason: date.season, world });
  }
  return world;
}
/** Explicit offline pack installation boundary, preserving every previous binding. */
export function allocateWaitingPortraits(source: PlayerPortraitState, catalog: PortraitCatalog): PlayerPortraitState {
  const ledger = validatePortraitState(source);
  const waiting = Object.values(ledger.reservations).filter((reservation) => !reservation.binding)
    .sort((left, right) => left.firstSeen.season - right.firstSeen.season
      || left.firstSeen.week - right.firstSeen.week
      || left.identity.identityId.localeCompare(right.identity.identityId));
  for (const reservation of waiting) bind(ledger, reservation, catalog);
  return ledger;
}
export function resolvePortrait(
  identity: PlayerVisualIdentity, age: number, ledger: PlayerPortraitState | undefined, catalog: PortraitCatalog,
): PortraitResolution {
  const checkpoint = portraitCheckpoint(age);
  const reservation = ledger?.reservations[identity.identityId];
  const binding = reservation?.binding;
  if (binding) {
    const entry = catalog.get(binding.lineageId);
    if (!entry || entry.packId !== binding.packId || entry.revision !== binding.revision
      || entry.canonicalFaceSha256 !== binding.canonicalFaceSha256 || !sameDNA(entry.anchors, binding.anchors)) {
      return { status: "fallback", identityId: identity.identityId, checkpoint, reason: "pack-unavailable" };
    }
    const asset = entry.assets.find((candidate) => candidate.age === checkpoint);
    if (!asset) return { status: "fallback", identityId: identity.identityId, checkpoint, reason: "age-unavailable" };
    return { status: "available", identityId: identity.identityId, checkpoint, binding, asset };
  }
  const recycled = reservation?.recycledFallback;
  if (recycled) {
    const entry = catalog.get(recycled.lineageId);
    const asset = entry && entry.packId === recycled.packId && entry.revision === recycled.revision
      ? entry.assets.find((candidate) => candidate.age === checkpoint)
      : undefined;
    if (entry && asset) {
      return {
        status: "available",
        identityId: identity.identityId,
        checkpoint,
        binding: {
          lineageId: entry.lineageId,
          packId: entry.packId,
          revision: entry.revision,
          canonicalFaceSha256: entry.canonicalFaceSha256,
          provenance: "catalog-adopted",
          anchors: structuredClone(entry.anchors),
        },
        asset,
        recycled: true,
      };
    }
  }
  return { status: "fallback", identityId: identity.identityId, checkpoint, reason: "awaiting-pack" };
}
export function portraitCoverage(world: PortraitWorld): { people: number; seen: number; photographed: number; awaitingPack: number; permanentlyReservedFaces: number } {
  const reservations = Object.values(world.playerPortraits?.reservations ?? {});
  return {
    people: canonicalPlayers(world).size, seen: reservations.length,
    photographed: reservations.filter((entry) => Boolean(entry.binding || entry.recycledFallback)).length,
    awaitingPack: reservations.filter((entry) => !entry.binding && !entry.recycledFallback).length,
    permanentlyReservedFaces: Object.keys(world.playerPortraits?.faceOwners ?? {}).length,
  };
}
