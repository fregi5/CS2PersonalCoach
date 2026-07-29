import type { AuditoryContactState, TeamAuditoryInformationState } from "./model.ts";

export function buildTeamAuditoryInformationState(tick: number, roundNumber: number, teamId: string, contactsByPlayer: Map<string, AuditoryContactState[]>): TeamAuditoryInformationState {
  const directlyAvailableToPlayers = [...contactsByPlayer.entries()].map(([listenerPlayerId, contacts]) => ({ listenerPlayerId, auditoryContactIds: contacts.map(contact => contact.contactId).sort() })).filter(item => item.auditoryContactIds.length).sort((a, b) => a.listenerPlayerId.localeCompare(b.listenerPlayerId));
  const possible = new Map<string, AuditoryContactState>();
  for (const contacts of contactsByPlayer.values()) for (const contact of contacts) if (!possible.has(contact.contactId)) possible.set(contact.contactId, {
    ...contact, confidence: Number((contact.confidence * .6).toFixed(4)),
    unavailableContext: [...new Set([...contact.unavailableContext, "voice_communication_unavailable"])],
  });
  const possiblySharedContacts = [...possible.values()].sort((a, b) => a.contactId.localeCompare(b.contactId));
  const values = possiblySharedContacts.map(contact => contact.confidence);
  return { tick, roundNumber, teamId, directlyAvailableToPlayers, possiblySharedContacts, confidence: values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(4)) : 0, unavailableContext: ["voice_communication_unavailable"] };
}
