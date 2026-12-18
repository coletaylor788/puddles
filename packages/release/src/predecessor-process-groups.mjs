const schema = "puddles.openclaw-predecessor-process-groups/v1";

// A descendant may finish after the process snapshot. Only discard its group
// after another snapshot proves that no member remains.
export function capturePredecessorProcessIdentity(pid, { startTimeOf, processRows }) {
  const startTime = startTimeOf(pid);
  if (startTime === null) throw new Error("Cannot establish gateway process identity");
  const rows = processRows();
  const descendants = new Set([pid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (descendants.has(row.parentPid) && !descendants.has(row.pid)) {
        descendants.add(row.pid);
        changed = true;
      }
    }
  }
  const processGroups = [...new Set(rows
    .filter(row => descendants.has(row.pid) && descendants.has(row.processGroupId))
    .map(row => row.processGroupId))]
    .sort((left, right) => left - right)
    .flatMap(groupPid => {
      const startTime = startTimeOf(groupPid);
      if (startTime !== null) return [{ pid: groupPid, startTime }];
      if (processRows().some(row => row.processGroupId === groupPid)) {
        throw new Error("Cannot establish gateway process group identity");
      }
      return [];
    });
  if (processGroups.length === 0) throw new Error("Cannot establish gateway process group ownership");
  return { schema, pid, startTime, processGroups };
}
