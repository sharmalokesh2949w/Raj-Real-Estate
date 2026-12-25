// Copy for the December 2026 redesign. It fills empty fields in the CMS once; after that the CMS is the source.
const p = (...x) => x.map(t => `<p>${t}</p>`).join("\n");
const lines = (...x) => x.join("\n");
const a = (href, t) => `<a href="${href}">${t}</a>`;

export const HOME = {
    heroTitle: "Find the right plot. Make your next move with confidence.",
    heroText: "Explore residential plots and townships in Jaipur, Ajmer, Navi Mumbai and Bhiwadi. See the layout and the RERA number, speak to us directly, and visit the site before you decide.",
    heroButton: "Explore projects",
    projectsTitle: "Featured projects",
    projectsText: "Plotted townships with their layout, amenities and RERA number on the page.",
    sizeTitle: "Understand the space before you make the decision",
    sizeText: "A plot’s area tells you how much land you get. Its shape tells you what you can do with it.\nTwo plots of 200 square yards can feel very different: one wide and easy to plan, the other narrow and deep. Ask for the width and the depth as well as the area, and check which side faces the road.",
    sizeRows: [[22.5, 40], [30, 45], [30, 60], [45, 60], [60, 75]],
    founderTitle: "A plot is easy to like and hard to undo",
    founderHtml: p(
        "Satish Kumar Sharma started Raj Real Estate in 2022. His advice to buyers begins with a question that has nothing to do with land: what do you need this plot for? A family that wants to build next year needs water, power and a finished road. Someone buying for later can wait for those, but not for a clean title.",
        "Then come the papers. A gate and a brochure can be ready long before the approvals are. So he asks buyers to look at the title, the approved layout and the RERA record before they talk about a booking amount, and to show them to a lawyer of their own.",
        "Location gets the same treatment. A plot can be ten minutes from a highway on a map and half an hour away on the only road that reaches it. That is why he wants people to stand on the site, at the time of day they would normally travel, before they decide.",
        "Price comes last, and in writing. What does the plot cost, what is added to it, and when is each amount due? When a buyer has those answers directly from the people responsible for them, there is much less left to worry about."),
    whyTitle: "Why buyers choose Raj Real Estate",
    whyText: "Buying a plot involves a developer, a local authority, a RERA record, a sub-registrar and a good deal of money. Our job is to make each step clear, and to be there from the first call to the registry.",
    whyHtml: [
        "<h3>You know who you are dealing with</h3>", p("We are advisers. The developer owns the project and signs your agreement, and you pay the developer directly. Nothing passes through us, so there is never a doubt about who has your money."),
        "<h3>We charge buyers no brokerage</h3>", p("You do not pay us a fee or a percentage for finding the plot. Government charges such as stamp duty and registration still apply, as they do on any purchase, and the developer may have charges of its own. Ask for all of them before you book."),
        "<h3>One written price, before you pay</h3>", p("Ask for a single sheet that shows the plot price, any charge for a corner or a wider road, development and maintenance charges, taxes, and the date each payment is due. We go through it with you line by line."),
        "<h3>Papers first</h3>", p(`Each project page shows the RERA number where the project has one, so you can look it up on the state’s website yourself. RERA is not the only paper that matters. ${a("/faqs#documents", "See what else to check")}.`),
        "<h3>Help when you live somewhere else</h3>", p("If you are in another city or state, we can take you through the layout and the documents on a call first. Then you travel once, for a site visit that is worth the journey.")
    ].join("\n"),
    compareTitle: "Buying through Raj Real Estate, and a typical broker-led purchase",
    compareRows: [
        ["Who you talk to", "Our team, and the developer for the agreement and payments", "Usually the broker, who speaks to the seller for you"],
        ["Brokerage", "None charged to the buyer", "Often a percentage or a fixed fee. Ask how much, and who pays it"],
        ["Price", "The developer’s price, with charges listed in writing before you book", "Can reach you through one or more people. Ask for the seller’s own quote"],
        ["Project papers", "RERA number on the project page, and we go through the documents with you", "Varies. Ask to see them before any payment"],
        ["Site visit", "We arrange it and go with you", "Usually arranged by the broker"],
        ["Help with the process", "From choosing a plot to registration", "Depends on what you agree with the broker"]
    ],
    compareNote: "Many brokers do careful work. This table shows what to ask, whoever you buy through.",
    cityTitle: "One way of working, in every city we cover",
    cityHtml: p(
        "Raj Real Estate does not want to be a name in just one city. Wherever you are looking, you should be able to understand the price, the papers and the process without going from one person to another.",
        `In ${a("/projects/navi-mumbai", "Navi Mumbai")}, our projects are around Panvel and Khalapur, among the hills on the Raigad side. In ${a("/projects/jaipur", "Jaipur")}, they lie to the south, at Chaksu, Vatika and nearby villages. ${a("/projects/ajmer", "Ajmer")} means Kishangarh, close to the airport and the highway, and ${a("/projects/bhiwadi", "Bhiwadi")} means Tapukara, beside the industrial areas on the Delhi side of Rajasthan.`,
        "We add a city when we have a project there that we can show you properly. Until then, we would rather say that we have nothing to offer."),
    videoTitle: "Hear from the people behind the projects",
    videoText: "Three interviews with Sumer Singh Saini, founder of Riyasat Infra, which develops several of the projects we list.",
    faqTitle: "Questions buyers ask before choosing a property",
    faqText: "Clear answers about approvals, plot sizes, pricing, site visits and paperwork, so you can prepare before you decide.",
    askTitle: "Let’s find a plot that fits your plans",
    askText: "Tell us which city, area or type of property you are looking at. We will explain what is available and arrange a site visit."
};

export const ABOUT = {
    aboutTitle: "We help people decide with the facts in front of them",
    aboutHtml: [
        p("Every property purchase has a story behind it. For one family, it is the first home they will build for themselves. For another, it is something to leave to their children. For many, it is years of savings going into a single decision. Raj Real Estate exists to help people make that decision with the right information.",
            "We started in 2022, in Jaipur, under Satish Kumar Sharma, who remains our founder and principal consultant. A buyer looking at a plot has to understand a layout plan, a registration number, an approval, a payment schedule and a piece of land they may have seen only once. Each of these is manageable. All of them together, with someone asking for a booking amount, is a lot. We wanted to slow that moment down and explain it."),
        "<h2>How we work with a buyer</h2>",
        p("We begin with the buyer, not the plot. Which city? What budget? Do you want to build soon, or hold the land? Who else in the family needs to agree? Only then do we suggest a project.",
            "Next, we open the layout plan together and look at plot sizes, road widths and what sits on either side. If it still makes sense, we arrange a site visit. A plan cannot show you the approach road, the land next door or how far away the nearest shop is."),
        "<h2>Straight answers, and direct payments</h2>",
        p("We are advisers, not the developer, and we tell people so. You pay the developer directly, and we charge buyers no brokerage. That keeps responsibilities clear. The developer owes you the plot and its papers. We owe you honest guidance."),
        "<h2>Papers before promises</h2>",
        p("We ask buyers to check the documents before they pay anything. Where a project has a RERA registration, its number is on the project page, so you can search for it on the state’s website yourself. Where we have not been able to confirm a detail, we leave it off the page. We are also happy for you to show the papers to your own lawyer. A good decision survives a second opinion."),
        "<h2>Where we work today</h2>",
        p(`Our projects are in four areas. Around Panvel and Khalapur in ${a("/projects/navi-mumbai", "the Navi Mumbai region")}, we list several townships by Riyasat Infra. In ${a("/projects/jaipur", "Jaipur")}, our projects are to the south of the city, at places such as Chaksu and Vatika. In ${a("/projects/ajmer", "Ajmer district")}, they are at Kishangarh. Near ${a("/projects/bhiwadi", "Bhiwadi")}, we list Bhumija Sunrise at Tapukara. Buyers call us from other cities and states too, and much of the early work happens by phone and WhatsApp.`),
        "<h2>What we want to be known for</h2>",
        p(`Land stays with a family for a long time. We would like people to feel comfortable, years after the registry, with how they were advised. That means telling a buyer when a plot does not suit them, and never promising what land will be worth later. If that is how you would like to buy, ${a("/projects", "look through our projects")} or ${a("/contact", "talk to us")}.`)
    ].join("\n"),
    visionText: "A property market where anyone, in any city we serve, can understand what they are buying before they pay for it.",
    missionText: "To give buyers checked information and written prices, put them in direct contact with the company responsible, explain each document in plain language, and stay with them from the first question to the registry."
};
export const WHY = { newTitle: "What happens when you buy through us", introText: "Every step from the first call to the registry, who does what, and the questions to ask anyone who sells you a plot.", bodyHtml: [
    "<h2>From the first call to the registry</h2>",
    `<ol>${["<strong>You tell us what the plot is for.</strong> City, budget, size, and whether you want to build soon. If nothing we list suits you, we say so.",
        `<strong>We suggest two or three projects.</strong> You see the layout, plot sizes, amenities and RERA number on ${a("/projects", "the project pages")}, and we answer questions by phone or WhatsApp.`,
        "<strong>We visit the site together.</strong> You walk the approach road, find the plot markers and see what is next door.",
        "<strong>You check the papers.</strong> We go through the title, approvals and draft agreement with you. Take copies to your own lawyer.",
        "<strong>The developer gives you the price in writing.</strong> Plot price, other charges, taxes and payment dates, on one sheet.",
        "<strong>You sign with the developer and pay the developer.</strong> Use a bank transfer or cheque, and keep every receipt.",
        "<strong>The sale is registered.</strong> We help you prepare for the sub-registrar’s office and stay in touch until you have your papers."].map(x => `<li>${x}</li>`).join("")}</ol>`,
    "<h2>Seven questions to ask any seller</h2>",
    `<ul>${["Who owns the land today, and can I see the chain of title?", "Which authority approved this layout, and on what date?", "What is the RERA number? If there is none, why is it not needed?", "Is there a loan, a charge or a court case on the land?", "What will I pay in total, and when?", "Which services work on site today, and which are planned?", "What happens to my money if I cancel, or if the project is late?"].map(x => `<li>${x}</li>`).join("")}</ul>`,
    p(`Good answers come with documents. If you want help reading them, ${a("/contact", "ask us")}, or start with ${a("/faqs", "the questions buyers ask most")}.`)
].join("\n") };

// [question, answer, topic, show on the homepage, link, link text]
export const FAQ2 = [
    ["How can I buy a residential plot in Jaipur?", "Start with your purpose and budget, then shortlist two or three areas. For each project, check the RERA record, the approved layout and the title papers, and visit the site. If you are satisfied, ask for the full cost in writing, sign the agreement for sale, make payments by bank transfer to the developer named in it, and register the sale deed at the sub-registrar’s office. Our Jaipur projects are at Chaksu, Vatika and other places south of the city.", "Buying", 1, "/projects/jaipur", "See our projects in Jaipur"],
    ["What documents should I check before purchasing a plot?", "Ask for the title documents and the chain of earlier sales, the approved layout plan, the land-use conversion or patta, the RERA registration certificate where the project needs one, an encumbrance search showing loans or charges on the land, and the draft agreement for sale. Check that the plot number, size and survey or khasra number match across all of them. A property lawyer can review the set for you.", "Documents", 1, "/disclaimer", "Read our property disclaimer"],
    ["How can I verify whether a plotted development is RERA registered?", "Copy the registration number from the project page and search for it on the official website of the state: rera.rajasthan.gov.in for Rajasthan, or maharera.maharashtra.gov.in for Maharashtra. The record should show the promoter, the approved layout, the registration dates and the project’s status. Make sure the name and location match what you are being sold.", "Documents", 1, "/projects", "Find the RERA number on a project page"],
    ["What is the difference between JDA approval and RERA registration?", "They answer different questions. The Jaipur Development Authority deals with planning in its area: land use, the layout, roads and the patta. RERA registration is with the state’s real estate regulator. It puts the promoter, the plans and the timeline on public record, and gives buyers a place to complain. One does not replace the other. Outside the JDA area, a different local authority handles the planning side.", "Documents", 1],
    ["How can I check the legal status of a township?", "Look at four things: who owns the land, whether its use has been converted for residential or commercial plots, whether the local authority has approved the layout, and whether the RERA record is current. Then ask if there is any court case or bank charge on the land. Public records help, but an independent lawyer’s title search is the safest way to confirm it.", "Documents", 0],
    ["What is included in the total plot purchase cost?", "The plot price is only the first part. There may be a premium for a corner plot, a wider road or a park-facing side, along with development or maintenance charges. Stamp duty, registration fees and any legal fees come on top. Rates differ by state and can change, so check the current ones with the registration department before you budget.", "Pricing", 1],
    ["Does Raj Real Estate charge brokerage?", "No. We do not charge buyers brokerage, and you pay the developer directly. Government charges and any charges set by the developer still apply. Ask for these in writing before you book.", "Pricing", 1, "/why-us", "See how buying through us works"],
    ["Can I book a site visit before making a decision?", "Yes, and we recommend it. We arrange visits every day between 9:30 am and 6:00 pm. Tell us the project and a day that suits you. While you are there, check the approach road, the plot markers, drainage and the land around the site.", "Visits", 1, "/contact", "Book a site visit"],
    ["Can someone living outside Rajasthan purchase a plot in Jaipur?", "Yes. An Indian resident does not need to live in Rajasthan to buy a residential plot there. Confirm that the land has been converted for residential use, because agricultural land follows different rules. NRIs should also check the foreign exchange rules, which do not allow them to buy agricultural land. If you cannot be present for registration, ask a lawyer about a power of attorney.", "Buying", 0],
    ["How can I compare residential plots in Jaipur and Ajmer?", "Compare the same things for each: price per square yard with all charges added, plot width and depth, road width, water and power on site today, and travel time to the places you will use. Our Jaipur projects are south of the city, while our Ajmer projects are at Kishangarh. The better choice depends on where you will live or work, so decide that first.", "Buying", 0, "/projects/ajmer", "See our projects in Ajmer"],
    ["What should I check before buying a plot near an airport or highway?", "Ask the local authority about building-height limits near an airport and the no-construction strip along a highway. Check whether any part of the land is marked for road widening. Then visit at different times to judge noise and traffic, and confirm that the plot has legal access from a public road. If a new road or airport is only planned, treat it as a plan.", "Buying", 0],
    ["What documents are needed during property registration?", "Buyers and sellers usually need the sale deed, identity and address proof, PAN details, photographs, the earlier title documents, and proof that stamp duty and fees have been paid. Two witnesses with identity proof are normally required. If the price is ₹50 lakh or more, the buyer generally has to deduct tax at source. The sub-registrar’s office can confirm the current list for your case.", "Documents", 0],
    ["How do I understand plot dimensions and square-yard measurements?", "Multiply the width by the depth. A plot of 30 by 60 feet is 1,800 square feet. One square yard is 9 square feet, so that is 200 square yards, or about 167 square metres. A bigha is not the same size everywhere, so always ask for the area in square yards or square metres.", "Plot sizes", 1],
    ["How can I enquire about available plots in Navi Mumbai?", "Open a project on our Navi Mumbai page and send the enquiry form, or message us on WhatsApp with your budget and the plot size you need. Our projects there are around Panvel and Khalapur. Availability changes, so ask for the current list before you plan a visit.", "Visits", 0, "/projects/navi-mumbai", "See our projects in Navi Mumbai"],
    ["How can I contact Raj Real Estate directly?", "Call or WhatsApp the number at the bottom of every page, write to us by email, or visit our office at Riyasat Tower in Jaipur during office hours. You can also leave your number in any form on this website and we will call you back.", "Visits", 0, "/contact", "Open the contact page"]
];
export const VIDEO2 = {
    PupucjEFLkI: { tag: "Hear the vision behind the developments", date: "2026-11-20T06:40:09-08:00", secs: 5245 },
    _ddxEjBm__0: { tag: "Explore property beyond the brochure", date: "2025-01-14T06:57:06-08:00", secs: 3277 },
    ocQTa9SGoTo: { tag: "Understand the people behind the places", date: "2025-05-24T07:26:26-07:00", secs: 1892 }
};
export const CITY2 = {
    "navi-mumbai": lines("Plotted townships around Panvel and Khalapur, each with its MahaRERA number.", "Our Navi Mumbai projects are on the Raigad side of Panvel, in villages such as Nadhal, Ambivali, Vavandhal and Panshil. This is plotted land with hills around it, not the built-up nodes of the city. Before you choose, travel from the site to your workplace once at the hour you would normally go. The Riyasat Sankalp is the largest at 37 acres, and it also has a ready villa."),
    jaipur: lines("Gated townships at Chaksu, Vatika and other places south of Jaipur.", "Most of our Jaipur projects are to the south of the city. They range from Riyasat Paradise II at Vatika, with 60 bighas, to Neelkanth Nagar at Chaksu, with 133 bighas. Before you compare prices, ask which authority approved each layout and on what date, and time the drive from the site to the parts of Jaipur you use."),
    ajmer: lines("Plotted townships at Kishangarh, in Ajmer district.", "Kishangarh is known for its marble trade, and has an airport and a national highway of its own. Both projects we list here have residential and commercial plots. If you are buying near the airport or the highway, ask about height limits and the space that must be left clear beside the road."),
    bhiwadi: lines("Plots at Tapukara, near the Khushkhera industrial area.", "Tapukara is on the Delhi side of Rajasthan. Bhumija Sunrise, the project we list here, places residential and commercial plots around a central park. The master plan road along its front is proposed, so ask about its status when you visit.")
};
export const TERMS = [
    p("These terms apply when you use rajrealestate.co. By using the website, you accept them."),
    "<h2>What we do</h2>", p("Raj Real Estate advises people who are looking for property, and lists projects built by other companies. We are not the developer of the projects on this website. Your purchase is a contract between you and the seller or developer named in your agreement."),
    "<h2>Information on this website</h2>", p(`We try to keep project details correct and current, but they come from developers and can change without notice. Nothing here is an offer or a guarantee. Read our ${a("/disclaimer", "property disclaimer")} before you rely on any detail.`),
    "<h2>Enquiries</h2>", p(`When you send a form, please give your own details and make sure they are correct. We use them to answer you, as our ${a("/privacypolicy", "privacy policy")} explains. An enquiry or a site visit does not reserve a plot or fix a price.`),
    "<h2>Payments</h2>", p("This website does not take payments. Pay only the company named in your agreement, by a method you can trace, and keep the receipt. If anyone asks you to pay an individual on our behalf, call us first."),
    "<h2>Content and links</h2>", p("The text and design of this website belong to Raj Real Estate. Project names, pictures and plans belong to their owners. Videos and links lead to other companies’ services, and we are not responsible for what they publish."),
    "<h2>Law</h2>", p("Indian law applies to these terms. Questions about them can be sent to us through the contact page.")
].join("\n");
export const DISCLAIMER = [
    p("Please read this before you use any project information on this website to make a decision."),
    "<h2>For general information</h2>", p("The content on this website helps you discover property and prepare questions. It is not an offer, a legal opinion or financial advice."),
    "<h2>See the property yourself</h2>", p("Inspect the property and visit the actual site before you commit. Check the approach road, the plot boundaries, and the services that are working today."),
    "<h2>Check the documents</h2>", p("Verify the ownership and title, land records, land use, sanctioned layout, development permissions, any applicable RERA registration and other relevant approvals. Use official records, and do not depend only on this website or a brochure."),
    "<h2>Read before you pay</h2>", p("Review the agreement and the payment schedule before you make any payment. Ask for every charge in writing."),
    "<h2>Details can change</h2>", p("Prices, availability, plot sizes, amenities, timelines and approvals may change. Get the current position confirmed in writing by the developer."),
    "<h2>Pictures and plans</h2>", p("Many pictures on this website are artist’s impressions. Images, maps, renders and layout drawings may not show the present condition of the site, and distances are approximate."),
    "<h2>No promise of returns</h2>", p("Property prices can go up or down. We do not guarantee any return, rent or increase in value."),
    "<h2>Get independent advice</h2>", p("Speak to your own lawyer and financial adviser where you need to. Nothing on this page limits the rights you have under Indian law, including under the Real Estate (Regulation and Development) Act, 2016.")
].join("\n");
export const SETTINGS2 = {
    footerIntro: "Raj Real Estate has advised plot buyers since 2022. We help you compare townships, check the papers and visit the site. You pay the developer directly.",
    footerDisclaimer: "Information on this website is for general guidance. Visit the site, and check the title, approvals and RERA record yourself before you pay. Prices, availability and plans can change, many pictures are artist’s impressions, and no future return is guaranteed."
};
export const FIELDS = { index: HOME, about: ABOUT, "why-us": WHY, faqs: { title: "Questions buyers ask", introText: "Answers about approvals, documents, plot sizes, prices, site visits and registration. If your question is not here, ask us." }, terms: { title: "Terms and conditions", bodyHtml: TERMS }, disclaimer: { title: "Property disclaimer", bodyHtml: DISCLAIMER }, blog: { title: "Read before you buy", introText: "Plain guides to choosing, checking and buying a plot in Jaipur, Navi Mumbai, Ajmer and Bhiwadi." } };
