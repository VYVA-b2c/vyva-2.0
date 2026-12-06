import { fireEvent,render,screen,waitFor,cleanup } from "@testing-library/react";
import { MemoryRouter,Route,Routes } from "react-router-dom";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import PackageCheckout from "./PackageCheckout";
const api=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/queryClient",()=>({apiFetch:api}));
function show(path:string) {render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/subscribe/:plan" element={<PackageCheckout/>}/></Routes></MemoryRouter>);}
afterEach(cleanup);beforeEach(()=>api.mockReset());
describe("account-bound package checkout",()=>{
  it.each([["essential","60","24.99"],["plus","150","44.99"],["premium","300","79.99"]])("shows the %s allowance before checkout",(plan,minutes,price)=>{
    show(`/subscribe/${plan}`);expect(screen.getByText(`${minutes} minutes per month · €${price}/month`)).toBeInTheDocument();expect(api).not.toHaveBeenCalled();
  });
  it("does not start a subscription automatically and displays checkout failures",async()=>{
    api.mockResolvedValue({ok:false,json:async()=>({error:"Select your VYVA profile"})});show("/subscribe/plus");
    fireEvent.click(screen.getByRole("button",{name:"Continue with Plus"}));
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("Select your VYVA profile"));
    expect(api.mock.calls[0]).toEqual(["/api/billing/packages/checkout",{method:"POST",body:JSON.stringify({plan_id:"plus"})}]);
  });
  it("does not claim payment success from a return URL alone",async()=>{
    api.mockResolvedValue({ok:true,json:async()=>({active:false})});show("/subscribe/plus?session_id=cs_live_fixture");
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("Payment confirmation is pending"));
    expect(screen.queryByRole("button",{name:"Continue with Plus"})).not.toBeInTheDocument();
  });
  it("does not offer checkout for Custom or an unknown plan",()=>{
    show("/subscribe/custom");expect(screen.getByRole("heading")).toHaveTextContent("Plan not found");expect(screen.queryByRole("button")).not.toBeInTheDocument();expect(api).not.toHaveBeenCalled();
  });
});
