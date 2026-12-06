import {StrictMode} from "react";
import { fireEvent,render,screen,waitFor,cleanup } from "@testing-library/react";
import { MemoryRouter,Route,Routes,useLocation } from "react-router-dom";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import PackageCheckout from "./PackageCheckout";
import ProtectedRoute from "@/components/ProtectedRoute";
const mocks=vi.hoisted(()=>({api:vi.fn(),open:vi.fn(),auth:{user:{id:"account-a"} as {id:string}|null,isLoading:false}}));
vi.mock("@/lib/queryClient",()=>({apiFetch:mocks.api}));
vi.mock("@/lib/packageCheckoutNavigation",()=>({openPackageCheckout:mocks.open}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>mocks.auth}));
function LoginTarget(){const location=useLocation();return <p>Sign in to continue to {location.state?.from}</p>;}
function show(path:string,strict=false) {
  const tree=<MemoryRouter initialEntries={[path]}><Routes><Route element={<ProtectedRoute/>}><Route path="/subscribe/:plan" element={<PackageCheckout/>}/></Route><Route path="/login" element={<LoginTarget/>}/></Routes></MemoryRouter>;
  return render(strict?<StrictMode>{tree}</StrictMode>:tree);
}
afterEach(cleanup);beforeEach(()=>{mocks.api.mockReset();mocks.open.mockReset();mocks.auth={user:{id:"account-a"},isLoading:false};});
describe("account-bound automatic package checkout",()=>{
  it.each([["essential","60","24.99"],["plus","150","44.99"],["premium","300","79.99"]])("opens %s without an extra click",async(plan,minutes,price)=>{
    mocks.api.mockResolvedValue({ok:true,json:async()=>({url:"https://checkout.stripe.com/c/pay/cs_live_fixture"})});
    show(`/subscribe/${plan}`);
    expect(screen.getByText(`${minutes} minutes per month · €${price}/month`)).toBeInTheDocument();
    await waitFor(()=>expect(mocks.open).toHaveBeenCalledOnce());
    expect(mocks.api).toHaveBeenCalledWith("/api/billing/packages/checkout",{method:"POST",body:JSON.stringify({plan_id:plan})});
  });
  it("waits for sign-in and preserves the selected plan destination",()=>{
    mocks.auth.user=null;show("/subscribe/plus");
    expect(screen.getByText("Sign in to continue to /subscribe/plus")).toBeInTheDocument();expect(mocks.api).not.toHaveBeenCalled();
  });
  it("waits for authentication to finish",()=>{mocks.auth.isLoading=true;show("/subscribe/plus");expect(mocks.api).not.toHaveBeenCalled();});
  it("does not duplicate checkout during StrictMode replay",async()=>{
    mocks.api.mockResolvedValue({ok:true,json:async()=>({url:"https://checkout.stripe.com/c/pay/cs_live_fixture"})});show("/subscribe/plus",true);
    await waitFor(()=>expect(mocks.open).toHaveBeenCalledOnce());expect(mocks.api).toHaveBeenCalledOnce();
  });
  it("shows account/profile errors and retries only on request",async()=>{
    mocks.api.mockResolvedValue({ok:false,json:async()=>({error:"Select your VYVA profile"})});show("/subscribe/plus");
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("Select your VYVA profile"));
    expect(mocks.api).toHaveBeenCalledOnce();expect(mocks.open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Try checkout again"}));await waitFor(()=>expect(mocks.api).toHaveBeenCalledTimes(2));
  });
  it("does not reopen Stripe after the visitor cancels",()=>{show("/subscribe/plus?cancelled=1");expect(mocks.api).not.toHaveBeenCalled();expect(screen.getByText(/Checkout cancelled/)).toBeInTheDocument();});
  it("does not claim payment success or reopen checkout on a return URL",async()=>{
    mocks.api.mockResolvedValue({ok:true,json:async()=>({active:false})});show("/subscribe/plus?session_id=cs_live_fixture");
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("Payment confirmation is pending"));
    expect(mocks.api).toHaveBeenCalledOnce();expect(mocks.open).not.toHaveBeenCalled();
  });
  it("does not offer checkout for Custom or an unknown plan",()=>{show("/subscribe/custom");expect(screen.getByRole("heading")).toHaveTextContent("Plan not found");expect(mocks.api).not.toHaveBeenCalled();});
});
