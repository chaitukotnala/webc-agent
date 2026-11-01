import {createIssuerHandler} from './processor-issuer-handler.ts';
import type {IssuerEnv} from './processor-issuer.ts';
// Entry module exports only the handler; workerd rejects non-handler named exports.
const handler=createIssuerHandler();
export default {fetch:(request:Request,env:IssuerEnv)=>handler(request,env)};
