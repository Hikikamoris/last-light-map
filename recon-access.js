// A collection query can be denied even when individual sector documents are
// readable. Check the fixed sector IDs directly; denied sectors stay private.
export async function readGrantedReconParents(sectorIds, read) {
  const results = await Promise.allSettled(sectorIds.map((id) => read(id)));
  const docs = [];
  for (const result of results) {
    if (result.status === "fulfilled") {
      if (result.value.exists()) docs.push(result.value);
    } else if (result.reason?.code !== "permission-denied") {
      throw result.reason;
    }
  }
  return docs;
}
