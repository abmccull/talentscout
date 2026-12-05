import type { Club, Contact, FinancialRecord, GameDate } from "../core/types";
import { isContactAccessSuspended } from "./contacts";

/** Club-side relationships can open an introduction until the person suspends access. */
export function canIntroduceAtClub(contact: Contact, club: Pick<Club, "id" | "name" | "shortName">, date: GameDate): boolean {
  return !!contact.organization && (contact.organization === club.id || contact.organization === club.name || contact.organization === club.shortName)
    && ["sportingDirector", "academyDirector", "academyCoach", "clubStaff", "scout", "coach"].includes(contact.type)
    && contact.relationship > 0 && !contact.dormant && !isContactAccessSuspended(contact, date);
}

/** The institution refuses new agency business. Previously earned money stays payable. */
export function isClubBlacklisted(finances: Pick<FinancialRecord, "blacklistedClubs"> | undefined, clubId: string): boolean {
  return finances?.blacklistedClubs?.includes(clubId) ?? false;
}
