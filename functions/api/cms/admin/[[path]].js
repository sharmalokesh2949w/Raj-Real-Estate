import { handleAdmin } from "../../../_shared/admin.js";

export const onRequest = context => handleAdmin(context.request, context.env);
