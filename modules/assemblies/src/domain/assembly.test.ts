import {describe,expect,it} from "vitest";
import {assembliesDomain} from "./assembly.js";
import {createAssemblyCanvasLayout,reviseAssemblyCanvasLayout} from "./layout.js";
const createdAt="2026-12-07T08:00:00.000Z";
const source={formatVersion:1 as const,content:{nodes:[{id:"n1",kind:"opaque"}]}};
describe("Assembly draft domain",()=>{
 it("creates immutable opaque source drafts",()=>{const result=assembliesDomain.create({id:"assembly-1",projectId:"project-1",name:" Portal ",source,createdAt});expect(result).toMatchObject({ok:true,value:{id:"assembly-1",projectId:"project-1",name:"Portal",revision:1,source}});if(result.ok)expect(Object.isFrozen(result.value.source.content)).toBe(true)});
 it("rejects cyclic non-JSON source",()=>{const cyclic:Record<string,unknown>={};cyclic.self=cyclic;expect(assembliesDomain.create({id:"assembly-1",projectId:"project-1",name:"Draft",source:{formatVersion:1,content:cyclic as never},createdAt})).toEqual({ok:false,error:{code:"assemblies.invalid_source"}})});
 it("rejects stale revisions",()=>{const created=assembliesDomain.create({id:"assembly-1",projectId:"project-1",name:"Draft",source,createdAt});if(!created.ok)throw new Error("Fixture creation failed");expect(assembliesDomain.revise({draft:{...created.value,revision:3},expectedRevision:2,changes:{name:"New"},updatedAt:"2026-12-07T08:01:00.000Z"})).toEqual({ok:false,error:{code:"assemblies.revision_conflict",expectedRevision:2,actualRevision:3}})});
 it("keeps layout changes independent from source revisions",()=>{const created=assembliesDomain.create({id:"assembly-1",projectId:"project-1",name:"Draft",source,createdAt});if(!created.ok)throw new Error("Fixture creation failed");const layout=createAssemblyCanvasLayout(created.value.id,[{nodeId:"n1",x:1,y:2}]);expect(layout.ok).toBe(true);if(!layout.ok)return;const next=reviseAssemblyCanvasLayout({layout:layout.value,expectedRevision:1,positions:[{nodeId:"n1",x:5,y:8}],viewport:{x:0,y:0,zoom:1.2}});expect(next).toMatchObject({ok:true,value:{revision:2}});expect(created.value.revision).toBe(1);expect(created.value.source).toEqual(source)});
 it("rejects duplicate layout node positions",()=>{expect(createAssemblyCanvasLayout("assembly-1" as never,[{nodeId:"n",x:0,y:0},{nodeId:"n",x:1,y:1}])).toEqual({ok:false,error:{code:"assemblies.layout.invalid"}})});
});
