import { handleCmsRequest } from "../../_shared/cms.js";

export async function onRequest(context) {
    return handleCmsRequest(context.request, context.env);
}
