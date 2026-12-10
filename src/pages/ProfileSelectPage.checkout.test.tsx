import {render,screen,fireEvent,waitFor,cleanup} from "@testing-library/react";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import ProfileSelectPage from "./ProfileSelectPage";
const mocks=vi.hoisted(()=>({api:vi.fn(),refresh:vi.fn(),invalidate:vi.fn(),fetch:vi.fn(),data:{activeProfileId:null,needsProfileSetup:false,needsProfileSelection:true,profiles:[{profileId:"parent-profile",role:"family",fullName:"Selected parent",displayName:null,preferredName:null,relationship:null,avatarUrl:null,isPrimary:false}]}}));
vi.mock("@tanstack/react-query",()=>({useQuery:()=>({data:mocks.data,isLoading:false})}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({refreshCurrentUser:mocks.refresh})}));
vi.mock("@/lib/queryClient",()=>({apiFetch:mocks.api,queryClient:{invalidateQueries:mocks.invalidate,fetchQuery:mocks.fetch}}));
afterEach(cleanup);beforeEach(()=>{vi.clearAllMocks();mocks.api.mockResolvedValue({ok:true,json:async()=>({activeProfileRole:"family"})});mocks.refresh.mockResolvedValue({activeProfileRole:"family"});mocks.invalidate.mockResolvedValue(undefined);mocks.data.needsProfileSelection=true;});
function show(){render(<MemoryRouter initialEntries={[{pathname:"/profiles/select",state:{from:"/subscribe/plus"}}]}><Routes><Route path="/profiles/select" element={<ProfileSelectPage/>}/><Route path="/subscribe/plus" element={<p>Plus checkout after profile selection</p>}/></Routes></MemoryRouter>);}
it("keeps Plus after explicitly selecting the family profile",async()=>{show();expect(screen.queryByText("Plus checkout after profile selection")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:/Selected parent/}));await waitFor(()=>expect(screen.getByText("Plus checkout after profile selection")).toBeInTheDocument());expect(mocks.api).toHaveBeenCalledWith("/api/profile/active-profile",expect.objectContaining({body:JSON.stringify({profileId:"parent-profile"})}));expect(mocks.fetch).not.toHaveBeenCalled();});
it("continues to Plus when one profile is already selected",async()=>{mocks.data.needsProfileSelection=false;show();await waitFor(()=>expect(screen.getByText("Plus checkout after profile selection")).toBeInTheDocument());expect(mocks.api).not.toHaveBeenCalled();});
