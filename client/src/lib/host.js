/**
 * Host controls belong to the room's current host and to the room owner.
 * The server computes `view.isHost` for the requesting player; fall back to the
 * ids so an older server (or a cached view) still behaves correctly.
 */
export function isViewHost(view, playerId) {
  if (!view || !playerId) return false;
  if (typeof view.isHost === "boolean") return view.isHost;
  return view.creatorId === playerId || view.ownerId === playerId;
}
