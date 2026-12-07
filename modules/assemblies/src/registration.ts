import {createModuleId,definePort,err,ok,type ModuleRegistration,type PortRegistry} from "@repo/core";
import {assembliesDomain,type AssembliesDomain} from "./domain/assembly.js";
export const assembliesDomainPort=definePort<AssembliesDomain>("assemblies.domain");
function register(registry:PortRegistry):ReturnType<ModuleRegistration["register"]>{const result=registry.register(assembliesDomainPort,assembliesDomain);return result.ok?ok(undefined):err({code:result.error.code,message:`Unable to register assemblies domain port: ${result.error.port}.`})}
export const assembliesModule:ModuleRegistration={id:createModuleId("assemblies"),version:"0.1.0",register};
