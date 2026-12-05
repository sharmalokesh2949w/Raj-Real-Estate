import {
    ALLOWED_BUDGETS,
    checkInquiryRateLimit,
    json,
    readJson,
    text,
    ValidationError
} from "../_shared/cms.js";

export async function onRequestPost({ request, env }) {
    if (!env.DB) return json({ success: false, error: "Enquiry storage is unavailable." }, 503);
    let limited;
    try {
        limited = await checkInquiryRateLimit(request, env, "inquiry");
    } catch (error) {
        console.error(
            "Enquiry rate limiting failed:",
            error instanceof Error ? error.name : "UnknownError"
        );
        return json({
            success: false,
            error: "Enquiry storage is temporarily unavailable. Please try again."
        }, 503);
    }
    if (limited) return limited;

    let inquiry;
    try {
        const body = await readJson(request);
        inquiry = {
            name: text(body.name, "Name", 120, { required: true }),
            phone: text(body.phone, "Phone number", 40, { required: true }),
            email: text(body.email === undefined ? "" : body.email, "Email", 160),
            message: text(body.message === undefined ? "" : body.message, "Message", 5000),
            budget: text(body.budget === undefined ? "" : body.budget, "Budget", 40),
            projectName: text(body.projectName === undefined ? "" : body.projectName, "Project", 120),
            sourceForm: text(
                body.sourceForm || body.formType || "Website enquiry",
                "Source form",
                120,
                { required: true }
            ),
            sourcePage: text(body.sourcePage || "/", "Source page", 300, { required: true })
        };
        if (inquiry.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inquiry.email)) {
            throw new ValidationError("Enter a valid email address.");
        }
        if (inquiry.budget && !ALLOWED_BUDGETS.has(inquiry.budget)) {
            throw new ValidationError("Choose a valid budget.");
        }
        if (Object.hasOwn(body, "budget") && !inquiry.budget) {
            throw new ValidationError("Choose a budget.");
        }
    } catch (error) {
        if (error instanceof ValidationError) {
            return json({ success: false, error: error.message }, 400);
        }
        console.error(
            "Enquiry validation failed:",
            error instanceof Error ? error.name : "UnknownError"
        );
        return json({
            success: false,
            error: "Enquiry details are invalid."
        }, 400);
    }

    try {
        const submittedAt = new Date().toISOString();
        const result = await env.DB.prepare(`
            INSERT INTO inquiries
                (name, phone, email, message, budget, project_name, source_form, source_page, status, submitted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
        `).bind(
            inquiry.name,
            inquiry.phone,
            inquiry.email,
            inquiry.message,
            inquiry.budget,
            inquiry.projectName,
            inquiry.sourceForm,
            inquiry.sourcePage,
            submittedAt
        ).run();
        const inquiryId = Number(result.meta.last_row_id);
        return json({
            success: true,
            message: "Inquiry saved successfully.",
            inquiry: { id: inquiryId, submittedAt }
        }, 201);
    } catch (error) {
        console.error(
            "Enquiry persistence failed:",
            error instanceof Error ? error.name : "UnknownError"
        );
        return json({
            success: false,
            error: "Enquiry storage is temporarily unavailable. Please try again."
        }, 503);
    }
}
