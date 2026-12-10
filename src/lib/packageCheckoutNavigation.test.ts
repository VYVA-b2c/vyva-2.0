import {expect,it} from "vitest";
import {openPackageCheckout,packageCheckoutReturnPath} from "./packageCheckoutNavigation";
it.each(["http://checkout.stripe.com/pay","https://checkout.stripe.com.evil.example/pay","https://evil.example/pay","https://user:password@checkout.stripe.com/pay","javascript:alert(1)"])("rejects an unsafe checkout destination: %s",url=>{expect(()=>openPackageCheckout(url)).toThrow("Invalid checkout destination");});
it.each(["/subscribe/essential","/subscribe/plus","/subscribe/premium?cancelled=1"])("keeps the approved sign-in return path %s",path=>{expect(packageCheckoutReturnPath(path)).toBe(path);});
it.each(["//evil.example","https://evil.example","/subscribe/custom","/subscribe/plus/other","/admin",null])("does not introduce an arbitrary sign-in return path %s",path=>{expect(packageCheckoutReturnPath(path)).toBeNull();});
