export type Block = string | string[];
export interface Section { id: string; title: string; body: Block[]; table?: { head: string[]; rows: string[][] } }
export interface Doc { slug: "privacy" | "terms" | "cookies" | "copyright"; nav: string; title: string; intro: string; sections: Section[] }

export const UPDATED = "10 December 2026";

export const DOCS: Record<Doc["slug"], Doc> = {
  privacy: {
    slug: "privacy", nav: "Privacy policy", title: "Privacy policy",
    intro: "What Oga Landlord collects, why we collect it, who can see it, and the choices you have. We wrote it in plain language because your tenants’ details deserve care.",
    sections: [
      { id: "who", title: "Who we are", body: [
        "Oga Landlord is a rent-management service for landlords, agents and tenants in Nigeria, operated by Sephry Tech from Enugu. In this policy “we”, “us” and “Oga Landlord” mean that service.",
        "We act as the data controller for your account details. For the tenant and property records a landlord adds, the landlord decides what is entered and we process it on their behalf to run the service.",
      ] },
      { id: "collect", title: "What we collect", body: [
        "We only collect what the service needs:",
        ["Account details: your name, email address, password (stored in scrambled form, never in plain text), whether you are a landlord, agent or tenant, and your phone number if you give it.",
         "Records you add: properties, units, tenants, tenancies, charges, payments, receipts, repair requests and agreements, including the names and contact details of the people in them.",
         "Plan details: which plan you are on and whether a payment succeeded. Card details are entered on Paystack’s own page; we never see or store your card number.",
         "Technical details: basic logs such as the time of a request, your approximate device and browser, and your IP address, kept for security and to fix problems."],
      ] },
      { id: "use", title: "How we use it", body: [
        ["To create your account, sign you in and keep your records.", "To generate receipts, reminders and tenancy agreements from the records you enter.", "To keep the service safe, prevent abuse and investigate problems.", "To bill paid plans and answer your questions.", "To meet legal duties that apply to us."],
        "Our reasons are to carry out our agreement with you, our legitimate interest in running a safe service, your consent where we ask for it, and legal obligations.",
        "We do not sell your data and we do not use it for advertising.",
      ] },
      { id: "share", title: "Who can see your data", body: [
        "Each landlord can see only their own records, plus whatever they choose to share with an agent they connect. Tenants see only their own tenancy and payments. A landlord can disconnect an agent at any time.",
        "A few trusted companies help us run the service and only handle data to do that job:",
        ["Our hosting and database provider, which stores your records and handles sign-in.", "Paystack, which processes plan payments.", "The email and messaging tools used to send you account messages."],
        "A small number of Oga Landlord administrators can open support tools. They use two-step sign-in, and what they do is logged. We may also share information when the law requires it, or to protect people from harm.",
      ] },
      { id: "tenants", title: "Landlords and tenant data", body: [
        "If you are a landlord, you are responsible for having a proper reason to record your tenants’ details, for keeping them accurate, and for using reminders respectfully. Please collect only what you need to manage the tenancy.",
        "If you are a tenant and want to know what a landlord holds about you, ask your landlord first. You can also contact us and we will help.",
      ] },
      { id: "keep", title: "How long we keep it", body: [
        "We keep your data while your account is open. When you ask us to delete your account we remove your records, except what we must keep by law, such as payment records, or for a short time in backups. Anonymous totals that cannot identify anyone may be kept.",
      ] },
      { id: "security", title: "How we protect it", body: [
        "Data travels over encrypted connections. Access rules in the database mean one landlord cannot read another landlord’s records. Administrator access needs two-step sign-in. No system is perfectly safe, so please use a strong, unique password and sign out on shared devices. If a breach puts you at risk we will tell you and the regulator as the law requires.",
      ] },
      { id: "rights", title: "Your rights", body: [
        "Under the Nigeria Data Protection Act 2023 you can ask to see your data, correct it, delete it, restrict or object to how it is used, receive a copy, and withdraw consent you gave. Many of these you can do yourself in Settings. For the rest, contact us.",
        "You can also complain to the Nigeria Data Protection Commission if you think we have mishandled your data.",
      ] },
      { id: "abroad", title: "Where data is processed", body: [
        "Our providers may process data in other countries. When that happens we rely on providers that protect data to a standard the Nigerian law accepts.",
      ] },
      { id: "children", title: "Children", body: ["Oga Landlord is for adults. We do not knowingly collect data from anyone under 18. If you think a child has given us details, tell us and we will remove them."] },
      { id: "changes", title: "Changes and contact", body: [
        "If we change this policy in a way that matters, we will tell you in the app or by email before it takes effect. The date at the top shows the latest version.",
        "To ask a question or use your rights, message us through any Sephry Tech channel listed at the bottom of our home page: X (@sephrytech), TikTok (@sephrytech) or the WhatsApp channel.",
      ] },
    ],
  },
  terms: {
    slug: "terms", nav: "Terms and conditions", title: "Terms and conditions",
    intro: "The rules for using Oga Landlord. By creating an account or using the service you agree to them, so please read them once.",
    sections: [
      { id: "agreement", title: "Agreement", body: ["These terms are an agreement between you and Oga Landlord, operated by Sephry Tech. They work together with our Privacy policy, Cookies notice and Copyright notice. If you do not agree, please do not use the service."] },
      { id: "eligibility", title: "Who can use it", body: ["You must be at least 18 and able to enter a binding agreement. If you use Oga Landlord for a business or a landlord’s property, you confirm you have the authority to do so."] },
      { id: "account", title: "Your account", body: [
        "Give accurate details and keep them up to date. Keep your password private and tell us quickly if you think someone else has used your account. You are responsible for what happens under it.",
        "You may only have the role you signed up for. Administrator access is not available to the public and cannot be requested through the app.",
      ] },
      { id: "what", title: "What the service is, and is not", body: [
        "Oga Landlord helps you record properties, tenants, rent, receipts and repairs, and helps you write reminders and agreements.",
        ["It is not a bank. We do not collect, hold or pay out rent for you.", "It is not legal, tax or financial advice. Agreement templates are a starting point; have a lawyer check anything important before it is signed.", "Reminders are drafts you send yourself. You decide what to send and how."],
      ] },
      { id: "content", title: "Your records and responsibilities", body: [
        "The records you add stay yours. You give us permission to store and process them only to run the service for you.",
        "You promise that you have the right to enter the information you add, that you will treat tenants fairly and respectfully, and that you will follow the tenancy, data protection and other laws that apply to you.",
      ] },
      { id: "use", title: "Acceptable use", body: [
        "Do not use Oga Landlord to:",
        ["break the law or harass, threaten or deceive anyone, including tenants", "enter information you have no right to use", "try to get into other people’s accounts or data", "probe, overload or test our security without written permission", "copy, scrape or resell the service", "pretend to be someone else or to be Oga Landlord"],
        "We may remove content or suspend an account that breaks these rules.",
      ] },
      { id: "plans", title: "Plans and payments", body: [
        "Every new landlord account starts on the Beta plan at no charge, with limits shown on the pricing section of our home page (currently up to 50 units and 5 agents). Paid plans will be introduced later, and we will tell you their price and what changes before you are charged.",
        "Paid plans are charged through Paystack. You can cancel at any time and the plan then runs to the end of the period you paid for. Unless the law says otherwise, payments already made are not refunded.",
      ] },
      { id: "agents", title: "Agents and connections", body: ["A landlord decides which agents can see their records and can remove an agent at any time. Agents must only use what they can see to help that landlord."] },
      { id: "availability", title: "Availability and changes", body: ["Oga Landlord is still growing. We work to keep it available and your data safe, but we cannot promise it will never be interrupted or free of mistakes. We may change or retire features. Please keep your own copy of anything you cannot afford to lose, such as signed agreements."] },
      { id: "ending", title: "Ending your account", body: ["You can stop using Oga Landlord and ask us to delete your account at any time. We may suspend or close an account that breaks these terms, puts others at risk, or is used unlawfully, and we will explain why where we can."] },
      { id: "ip", title: "Our content", body: ["Oga Landlord, its design, software, logo and wording belong to us or our licensors. Our Copyright notice explains what you may and may not do with them."] },
      { id: "liability", title: "Limits on our responsibility", body: [
        "We provide the service as it is. As far as the law allows, we are not responsible for lost rent, disputes between landlords and tenants, decisions you make using the service, or indirect losses. Nothing here limits responsibility that cannot be limited by law, such as for fraud.",
        "You agree to cover reasonable losses we suffer because you broke these terms or the law.",
      ] },
      { id: "law", title: "Law, disputes and changes", body: [
        "These terms follow the laws of the Federal Republic of Nigeria. If something goes wrong, please contact us first so we can try to fix it. If we cannot, the Nigerian courts decide.",
        "We may update these terms. If a change matters we will tell you before it applies, and using the service afterwards means you accept it. Questions can be sent through any Sephry Tech channel on our home page.",
      ] },
    ],
  },
  cookies: {
    slug: "cookies", nav: "Cookies", title: "Cookies notice",
    intro: "Oga Landlord uses only the small pieces of browser storage it needs to work. There are no advertising cookies and no third-party analytics trackers.",
    sections: [
      { id: "what", title: "What cookies and similar storage are", body: ["Cookies and similar browser storage are small files or entries that a website keeps on your device. We use the word “cookies” for both in this notice."] },
      { id: "use", title: "What we use", body: [
        "Everything below is essential or a choice you made, so we do not show a cookie banner.",
      ], table: {
        head: ["Name", "What it does", "How long"],
        rows: [
          ["Sign-in session (starts with sb-)", "Keeps you signed in and proves it is you when the app asks for your records.", "Until you sign out or the session expires"],
          ["oga-theme", "Remembers whether you chose light or dark mode.", "Until you clear your browser data"],
          ["oga-side", "Remembers whether you collapsed the sidebar.", "Until you clear your browser data"],
        ],
      } },
      { id: "not", title: "What we do not use", body: [["Advertising or tracking cookies.", "Third-party analytics that follow you across sites.", "Cookies that sell or share your activity."]] },
      { id: "third", title: "Other websites", body: ["When you pay for a plan you go to Paystack’s own page, which sets its own cookies under its own notice. We do not control those. Links to X, TikTok and WhatsApp open those services, which have their own rules."] },
      { id: "control", title: "Your choices", body: [
        "You can clear or block storage in your browser settings. If you block the sign-in session you will not be able to log in, and clearing it signs you out. Clearing the theme or sidebar entries just resets those choices.",
      ] },
      { id: "changes", title: "Changes", body: ["If we ever add a cookie that is not essential, we will update this page and ask for your permission first. Questions can be sent through any Sephry Tech channel on our home page."] },
    ],
  },
  copyright: {
    slug: "copyright", nav: "Copyright", title: "Copyright notice",
    intro: "Who owns what in Oga Landlord, what you may do with it, and how to tell us if you think something here copies your work.",
    sections: [
      { id: "ownership", title: "Who owns what", body: [
        "© 2026 Oga Landlord and Sephry Tech. All rights reserved.",
        "This covers the software, screens and design, the Oga Landlord name, the crest logo, the written text, the receipt and agreement layouts, and the icons and artwork we made. “Oga Landlord” and the crest are our marks.",
      ] },
      { id: "yours", title: "What stays yours", body: ["Your records, such as property details, tenant information, payments and the documents you create, belong to you. You give us permission to store and process them only so we can run the service for you, as explained in the Terms and the Privacy policy."] },
      { id: "may", title: "What you may do", body: [["Use Oga Landlord for your own rental business or tenancy.", "Print, download and share the receipts, reminders and agreements you generate for your tenancies.", "Quote a short part of this site with a link back, for example in a review."]] },
      { id: "may-not", title: "What you may not do", body: [["Copy, sell, rent out or republish the service, its design or its text.", "Reverse engineer, scrape or attempt to extract the source code.", "Use the name, crest or look of Oga Landlord in a way that suggests we back you.", "Remove copyright or ownership notices."]] },
      { id: "third", title: "Third-party material", body: ["Oga Landlord is built with open-source software and fonts, which stay under their own licences. The typefaces are used under the SIL Open Font License. Their authors keep their rights."] },
      { id: "report", title: "Reporting a copyright problem", body: [
        "If you believe something in Oga Landlord copies your work without permission, message us through any Sephry Tech channel on our home page and include:",
        ["a description of the work and where you published it", "where in Oga Landlord you found the copy", "your name and a way to reach you", "a statement that you are the owner or act for the owner, and that your report is made in good faith"],
        "We will look at it promptly, may remove the material while we do, and will tell the person who posted it so they can respond. We may close the accounts of people who repeatedly copy others’ work.",
      ] },
      { id: "law", title: "Law", body: ["This notice follows the Copyright Act 2022 of Nigeria and applies to everyone who uses Oga Landlord."] },
    ],
  },
};
