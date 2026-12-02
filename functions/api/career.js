import {
    checkInquiryRateLimit,
    json,
    readJson,
    text,
    ValidationError
} from "../_shared/cms.js";

export async function onRequestPost({ request, env }) {
    if (!env.DB) {
        return json({
            success: false,
            error: "Career applications are temporarily unavailable. Please try again later."
        }, 503);
    }
    let limited;
    try {
        limited = await checkInquiryRateLimit(request, env, "career");
    } catch (error) {
        console.error(
            "Career application rate limiting failed:",
            error instanceof Error ? error.name : "UnknownError"
        );
        return json({
            success: false,
            error: "Career applications are temporarily unavailable. Please try again later."
        }, 503);
    }
    if (limited) return limited;

    let body;
    try {
        body = await readJson(request);
    } catch (error) {
        return json({
            success: false,
            error: error instanceof ValidationError ? error.message : "Application details are invalid."
        }, 400);
    }
    let application;
    try {
        application = {
            name: text(body.name, "Name", 160, { required: true }),
            phone: text(body.phone, "Phone number", 160, { required: true }),
            email: text(body.email, "Email", 160, { required: true }),
            address: text(body.address, "Address", 500, { required: true }),
            qualification: text(body.qualification, "Qualification", 160, { required: true }),
            experience: text(body.experience, "Experience", 160, { required: true }),
            appliedPosition: text(body.appliedPosition, "Applied position", 160, { required: true }),
            resumeUrl: text(body.resumeUrl === undefined ? "" : body.resumeUrl, "Resume URL", 2048),
            coverLetter: text(body.coverLetter === undefined ? "" : body.coverLetter, "Cover letter", 5000)
        };
    } catch (error) {
        return json({
            success: false,
            error: error instanceof ValidationError ? error.message : "Application details are invalid."
        }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(application.email)) {
        return json({ success: false, error: "Enter a valid email address." }, 400);
    }
    if (application.resumeUrl) {
        try {
            const resumeUrl = new URL(application.resumeUrl);
            if (resumeUrl.protocol !== "https:" || resumeUrl.username || resumeUrl.password) {
                throw new Error("invalid resume link");
            }
        } catch {
            return json({ success: false, error: "Resume URL must be a valid HTTPS address." }, 400);
        }
    }
    try {
        const submittedAt = new Date().toISOString();
        const result = await env.DB.prepare(`
            INSERT INTO career_applications
                (name, phone, email, address, qualification, experience, applied_position,
                 resume_url, cover_letter, status, submitted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
        `).bind(
            application.name,
            application.phone,
            application.email,
            application.address,
            application.qualification,
            application.experience,
            application.appliedPosition,
            application.resumeUrl,
            application.coverLetter,
            submittedAt
        ).run();
        return json({
            success: true,
            message: "Application submitted.",
            application: {
                id: Number(result.meta.last_row_id),
                submittedAt
            }
        }, 201);
    } catch (error) {
        console.error(
            "Career application persistence failed:",
            error instanceof Error ? error.name : "UnknownError"
        );
        return json({
            success: false,
            error: "Career application storage is temporarily unavailable. Please try again later."
        }, 503);
    }
}
