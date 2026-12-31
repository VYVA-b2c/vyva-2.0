// Shared review maps only. Standalone practice keeps its legacy timing.
export function spatialStudySeconds(rows:unknown,cols:unknown):number|null {
  if(rows!==cols)return null;
  return rows===4 ? 5 : rows===5 ? 7 : rows===6 ? 9 : null;
}

export const SPATIAL_VERSION="spatial-grid-timing-2";
