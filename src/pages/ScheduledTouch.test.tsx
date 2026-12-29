import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ScheduledTouch from "./ScheduledTouch";

vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({isLoading:true})}));

it("opens only direct reminders without waiting for account loading",()=>{
  const replace=vi.fn();
  const ticket="bc0200aa11ff"+"a".repeat(52);
  try {
    vi.stubGlobal("location",{hash:"#"+ticket,replace});
    const view=render(<ScheduledTouch/>);
    expect(replace).toHaveBeenCalledWith("https://console.vyva.life/member/brain-coach#"+ticket);
    replace.mockClear();
    location.hash="#"+"b".repeat(64);
    view.rerender(<ScheduledTouch/>);
    expect(replace).not.toHaveBeenCalled();
    location.hash="#"+ticket+"/extra";
    view.rerender(<ScheduledTouch/>);
    expect(replace).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
