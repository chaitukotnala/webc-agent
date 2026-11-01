import {createAuthorityHandler,type AuthorityEnv} from './processor-authority-handler.ts';
// Entry module exports only the handler; workerd rejects non-handler named exports.
const handler=createAuthorityHandler();
export default {fetch:(request:Request,env:AuthorityEnv)=>handler(request,env)};
