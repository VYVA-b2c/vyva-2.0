import { createHash, createHmac } from "node:crypto";

// Neither button credential grants the other. The console sends only a commitment.
export function privateDual(token:string, schedule:string, recipient:string, due:number) {
  const mac=createHmac("sha256",token).update(JSON.stringify(["dual-v1",schedule,recipient,due])).digest("hex");
  const touch="bc0200aa11ff"+mac.slice(0,52);
  return {touch, commitment:createHash("sha256").update("invite:"+touch).digest("hex")};
}

export function matchesPrivateButtons(rows:unknown) {
  if(!Array.isArray(rows)) return false;
  const buttons=rows.find(item=>item?.type==="BUTTONS")?.buttons;
  return Array.isArray(buttons) && buttons.length===2 && buttons[0]?.type==="URL" &&
    buttons[0].url==="https://v2.vyva.life/brain-coach/scheduled#{{1}}" &&
    buttons[1]?.type?.toUpperCase()==="VOICE_CALL";
}
