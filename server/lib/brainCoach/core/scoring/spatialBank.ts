import {NUMBER_LANGUAGES} from "../../../../../shared/numberMemoryTouch.js";
import {isDeepStrictEqual} from "node:util";
import {validSpatialMap} from "./spatialTrace.js";
import type {ContentItem} from "../types.js";
import {SPATIAL_VERSION} from "../../../../../shared/spatialStudy.js";
const maps = [
{"grid_rows":4,"grid_cols":4,"route_nodes":[{"row":0,"col":3},{"row":1,"col":3},{"row":1,"col":2},{"row":1,"col":1},{"row":1,"col":0},{"row":0,"col":0}],"step_count":6,"difficulty_tier":1,"memorise_seconds":5,"blocked_cells":[],"landmark_cells":[],"exposure":"map-1-1"},
{"grid_rows":4,"grid_cols":4,"route_nodes":[{"row":1,"col":0},{"row":1,"col":1},{"row":0,"col":1},{"row":0,"col":2},{"row":0,"col":3},{"row":1,"col":3}],"step_count":6,"difficulty_tier":1,"memorise_seconds":5,"blocked_cells":[],"landmark_cells":[],"exposure":"map-1-2"},
{"grid_rows":4,"grid_cols":4,"route_nodes":[{"row":3,"col":1},{"row":2,"col":1},{"row":2,"col":2},{"row":1,"col":2},{"row":1,"col":3},{"row":0,"col":3}],"step_count":6,"difficulty_tier":2,"memorise_seconds":5,"blocked_cells":[],"landmark_cells":[],"exposure":"map-2-1"},
{"grid_rows":4,"grid_cols":4,"route_nodes":[{"row":0,"col":1},{"row":0,"col":2},{"row":1,"col":2},{"row":2,"col":2},{"row":2,"col":1},{"row":2,"col":0}],"step_count":6,"difficulty_tier":2,"memorise_seconds":5,"blocked_cells":[],"landmark_cells":[],"exposure":"map-2-2"},
{"grid_rows":4,"grid_cols":4,"route_nodes":[{"row":1,"col":3},{"row":2,"col":3},{"row":3,"col":3},{"row":3,"col":2},{"row":3,"col":1},{"row":3,"col":0},{"row":2,"col":0}],"step_count":7,"difficulty_tier":3,"memorise_seconds":5,"blocked_cells":[],"landmark_cells":[],"exposure":"map-3-1"},
{"grid_rows":4,"grid_cols":4,"route_nodes":[{"row":0,"col":0},{"row":0,"col":1},{"row":0,"col":2},{"row":0,"col":3},{"row":1,"col":3},{"row":2,"col":3},{"row":2,"col":2}],"step_count":7,"difficulty_tier":3,"memorise_seconds":5,"blocked_cells":[],"landmark_cells":[],"exposure":"map-3-2"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":1,"col":0},{"row":2,"col":0},{"row":3,"col":0},{"row":4,"col":0},{"row":4,"col":1},{"row":4,"col":2},{"row":4,"col":3}],"step_count":7,"difficulty_tier":4,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-4-1"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":4,"col":1},{"row":3,"col":1},{"row":3,"col":2},{"row":2,"col":2},{"row":2,"col":3},{"row":1,"col":3},{"row":1,"col":4}],"step_count":7,"difficulty_tier":4,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-4-2"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":3,"col":1},{"row":3,"col":2},{"row":4,"col":2},{"row":4,"col":3},{"row":4,"col":4},{"row":3,"col":4},{"row":2,"col":4},{"row":2,"col":3}],"step_count":8,"difficulty_tier":5,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-5-1"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":2,"col":0},{"row":1,"col":0},{"row":0,"col":0},{"row":0,"col":1},{"row":0,"col":2},{"row":0,"col":3},{"row":0,"col":4},{"row":1,"col":4}],"step_count":8,"difficulty_tier":5,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-5-2"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":2,"col":3},{"row":2,"col":2},{"row":2,"col":1},{"row":1,"col":1},{"row":0,"col":1},{"row":0,"col":2},{"row":0,"col":3},{"row":0,"col":4}],"step_count":8,"difficulty_tier":6,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-6-1"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":4,"col":2},{"row":4,"col":1},{"row":4,"col":0},{"row":3,"col":0},{"row":2,"col":0},{"row":2,"col":1},{"row":1,"col":1},{"row":0,"col":1}],"step_count":8,"difficulty_tier":6,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-6-2"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":4,"col":3},{"row":3,"col":3},{"row":2,"col":3},{"row":2,"col":2},{"row":1,"col":2},{"row":0,"col":2},{"row":0,"col":1},{"row":0,"col":0},{"row":1,"col":0}],"step_count":9,"difficulty_tier":7,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-7-1"},
{"grid_rows":5,"grid_cols":5,"route_nodes":[{"row":0,"col":0},{"row":0,"col":1},{"row":1,"col":1},{"row":1,"col":2},{"row":2,"col":2},{"row":2,"col":3},{"row":2,"col":4},{"row":3,"col":4},{"row":4,"col":4}],"step_count":9,"difficulty_tier":7,"memorise_seconds":7,"blocked_cells":[],"landmark_cells":[],"exposure":"map-7-2"},
{"grid_rows":6,"grid_cols":6,"route_nodes":[{"row":5,"col":2},{"row":4,"col":2},{"row":4,"col":3},{"row":3,"col":3},{"row":2,"col":3},{"row":2,"col":4},{"row":1,"col":4},{"row":1,"col":5},{"row":0,"col":5}],"step_count":9,"difficulty_tier":8,"memorise_seconds":9,"blocked_cells":[],"landmark_cells":[],"exposure":"map-8-1"},
{"grid_rows":6,"grid_cols":6,"route_nodes":[{"row":0,"col":4},{"row":0,"col":3},{"row":0,"col":2},{"row":1,"col":2},{"row":2,"col":2},{"row":2,"col":3},{"row":2,"col":4},{"row":3,"col":4},{"row":4,"col":4}],"step_count":9,"difficulty_tier":8,"memorise_seconds":9,"blocked_cells":[],"landmark_cells":[],"exposure":"map-8-2"},
{"grid_rows":6,"grid_cols":6,"route_nodes":[{"row":5,"col":5},{"row":4,"col":5},{"row":4,"col":4},{"row":4,"col":3},{"row":3,"col":3},{"row":2,"col":3},{"row":1,"col":3},{"row":1,"col":2},{"row":1,"col":1},{"row":1,"col":0}],"step_count":10,"difficulty_tier":9,"memorise_seconds":9,"blocked_cells":[],"landmark_cells":[],"exposure":"map-9-1"},
{"grid_rows":6,"grid_cols":6,"route_nodes":[{"row":5,"col":5},{"row":4,"col":5},{"row":3,"col":5},{"row":2,"col":5},{"row":2,"col":4},{"row":2,"col":3},{"row":2,"col":2},{"row":3,"col":2},{"row":3,"col":1},{"row":3,"col":0}],"step_count":10,"difficulty_tier":9,"memorise_seconds":9,"blocked_cells":[],"landmark_cells":[],"exposure":"map-9-2"},
{"grid_rows":6,"grid_cols":6,"route_nodes":[{"row":3,"col":4},{"row":3,"col":5},{"row":4,"col":5},{"row":5,"col":5},{"row":5,"col":4},{"row":5,"col":3},{"row":5,"col":2},{"row":5,"col":1},{"row":5,"col":0},{"row":4,"col":0}],"step_count":10,"difficulty_tier":10,"memorise_seconds":9,"blocked_cells":[],"landmark_cells":[],"exposure":"map-10-1"},
{"grid_rows":6,"grid_cols":6,"route_nodes":[{"row":2,"col":3},{"row":1,"col":3},{"row":1,"col":2},{"row":0,"col":2},{"row":0,"col":1},{"row":0,"col":0},{"row":1,"col":0},{"row":2,"col":0},{"row":3,"col":0},{"row":4,"col":0}],"step_count":10,"difficulty_tier":10,"memorise_seconds":9,"blocked_cells":[],"landmark_cells":[],"exposure":"map-10-2"},
];
export function validSpatialItem(item:ContentItem|null, language:string, level:number) {
  if(!item?.isActive || item.activityKey!=="spatial_navigator" || item.contentVersion!==SPATIAL_VERSION ||
    item.language!==language || item.level!==level || !item.payload ||
    !validSpatialMap(item.payload,language,level))return false;
  const map=maps.find(m=>m.exposure===item.payload.exposure);
  return !!map && isDeepStrictEqual(item.payload,{...map,language});
}

export function spatialDrafts(){
  return maps.flatMap(map=>NUMBER_LANGUAGES.map(language=>({
    activity_key:"spatial_navigator",content_version:SPATIAL_VERSION,
    language,level:Math.ceil(map.difficulty_tier/2),payload:{...structuredClone(map),language},
    is_active:false,reviewed_at:null,reviewed_by:null,
  })));
}
