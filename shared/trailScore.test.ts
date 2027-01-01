import { expect, it } from "vitest";
import { trailScore } from "./trailScore.js";

it("penalizes every wrong tap, even at full speed", () => {
  expect(trailScore(8,8,2000,45000,false,1)).toMatchObject({
    accuracy_pct:88.89, speed_pct:100, combined_accuracy_pct:94.44, score:933, completed:true,
  });
  for(let n=5;n<=25;n++){
    for(const elapsed of [1,30000,45000,60000,120000]){
      const clean=trailScore(n,n,elapsed,30000,false,0);
      const speed=Math.max(0,Math.min(100,(60000-elapsed)/300));
      expect(clean.score).toBe(Math.round(600+speed*4));
      for(const errors of [1,2,n,n*10,2147483647]){
        const r=trailScore(n,n,elapsed,30000,false,errors);
        expect(r.score).toBeLessThan(clean.score);
        expect(r.accuracy_pct).toBeLessThan(100);
        expect(r.combined_accuracy_pct).toBeLessThan(100);
        expect(r.score).toBe(Math.round(600*n/(n+errors)+4*speed));
      }
    }
    expect(trailScore(n-1,n,null,30000,true,1)).toMatchObject({completed:false,score:0,speed_pct:0});
  }
});
