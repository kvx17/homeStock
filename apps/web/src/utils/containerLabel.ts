type ContainerLike = {
  id: string;
  name: string;
  roomId?: string;
  ancestorIds?: string[];
};

type RoomLike = { id: string; name: string };

/** Room / ancestor / name path for a container. */
export function containerLabel(
  c: ContainerLike,
  containers: ContainerLike[],
  rooms: RoomLike[],
): string {
  const room = rooms.find((r) => r.id === c.roomId);
  const byId = new Map(containers.map((x) => [x.id, x]));
  const parts: string[] = [];
  if (room) parts.push(room.name);
  for (const aid of c.ancestorIds || []) {
    const a = byId.get(aid);
    if (a) parts.push(a.name);
  }
  parts.push(c.name);
  return parts.join(' / ');
}
