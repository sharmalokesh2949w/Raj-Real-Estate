// Enquiry stages, and the alert sent after an enquiry is safely stored.
export const STAGES = {
    new: "New", contacted: "Contacted", qualified: "Qualified", visit: "Site Visit Scheduled",
    negotiation: "Negotiation", converted: "Converted", lost: "Lost", closed_old: "Closed (old)"
};
// The older status column accepts three values only, so it follows the stage.
export const statusForStage = stage => stage === "new" ? "new" : ["converted", "lost", "closed_old"].includes(stage) ? "closed" : "contacted";

export async function sendAlert(env, id, lead) {
    let result = "not_configured";
    if (env.RESEND_API_KEY && env.ALERT_EMAIL_FROM && env.ALERT_EMAIL_TO) {
        try {
            const response = await fetch("https://api.resend.com/emails", {
                method: "POST", signal: AbortSignal.timeout(8000),
                headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `enquiry-${id}` },
                body: JSON.stringify({
                    from: env.ALERT_EMAIL_FROM, to: env.ALERT_EMAIL_TO.split(",").map(x => x.trim()), subject: `New enquiry: ${lead.projectName || lead.location || "website"}`.replace(/[\r\n]/g, " "),
                    text: `Name: ${lead.name}\nPhone: ${lead.phone}\nEmail: ${lead.email || "Not given"}\nProject: ${lead.projectName || "Not sure yet"}\nLocation: ${lead.location || "Not given"}\nBudget: ${lead.budget || "Not given"}\nMessage: ${lead.message || "None"}\n${lead.brochure ? `Brochure: ${lead.brochure}\n` : ""}\nOpen it: https://rajrealestate.co/admin/#lead-${id}`
                })
            });
            result = response.ok ? "sent" : `failed_${response.status}`;
        } catch (error) { result = "failed"; }
    }
    if (result.startsWith("failed")) console.error("Enquiry alert failed for enquiry", id, result);
    try { await env.DB.prepare("UPDATE inquiries SET notify_status = ? WHERE id = ?").bind(result, id).run(); } catch { /* The enquiry itself is already stored. */ }
}
