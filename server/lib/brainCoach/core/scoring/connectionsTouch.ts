import {buildConnectionsLevels,type ConnectionsPayload} from "../../../../../src/games/memory/connectionsData.js";
import {connectionsEditorial} from "./connectionsEditorial.js";
import {choiceBank, orderedOptions} from "./memoryChoices.js";

export const connectionsTouch=choiceBank("association_memory",buildConnectionsLevels,(content,id)=>{
  const p=content.payload as unknown as ConnectionsPayload;
  if(p.roundVersion!=="connections_v2") throw Error("Unexpected source version");
  const {roundVersion,scenarioId,context,connections,resetNumbers}=p;
  const questions=p.questions.map(({prompt,options},i)=>({prompt,options:orderedOptions(options,id,i)}));
  return {
    view:{roundVersion,scenarioId,context,connections,resetNumbers,
      questions},
    solutions:p.questions.map((q,i)=>questions[i].options.indexOf(q.answer)),
    // Scenario and study shape persist across translations and repeated native levels.
    exposure:[scenarioId,connections.length,!!connections[0].item,!!connections[0].time].join("/"),
  };
},connectionsEditorial);
