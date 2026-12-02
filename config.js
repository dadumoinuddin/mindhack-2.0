/**
 * ============================================================
 *  MindHack 2.0 — Central Event Configuration
 *  Update this file when official details are confirmed.
 * ============================================================
 */

const MINDHACK_CONFIG = {
  // ── Event Identity ─────────────────────────────────────────
  event: {
    name: "MindHack 2.0",
    tagline: "Hack the Future. Build the Impossible.",
    edition: "2nd Edition",
    year: "2026",
  },

  // ── Dates & Venue ──────────────────────────────────────────
  // Countdown target date in ISO 8601 format with timezone offset
  dates: {
    targetDate: "2027-03-19T00:00:00+05:30", // 19 March 2027, 12:00 AM IST
    startDate: "2027-03-19T00:00:00+05:30",
    endDate: "2027-03-20T18:00:00+05:30",
    displayStart: "19 March 2027",
    displayEnd: "20 March 2027",
    registrationDeadline: "To Be Announced",
  },

  venue: {
    name: "To Be Announced",
    address: "To Be Announced",
    city: "To Be Announced",
    mapLink: "https://maps.app.goo.gl/5XGqnnsn381Cb6FV7",
  },

  // ── Participation ───────────────────────────────────────────
  participation: {
    teamSize: { min: 2, max: 5 },
    eligibility: [
      "Open to all undergraduate and postgraduate students",
      "Students must carry a valid college ID card",
      "Inter-college and cross-department teams are encouraged",
      "Each participant may register in only one team",
    ],
  },

  // ── Domains ────────────────────────────────────────────────
  // Replace placeholder domains when officially confirmed.
  domains: [
    {
      title: "Artificial Intelligence & Machine Learning",
      description: "Build intelligent systems, predictive models, and AI-powered solutions.",
      status: "tba",          // "confirmed" | "tba"
    },
    {
      title: "Web3 & Decentralised Technologies",
      description: "Explore blockchain, smart contracts, and decentralised applications.",
      status: "tba",
    },
    {
      title: "HealthTech & MedTech",
      description: "Create technology solutions that advance healthcare and wellness.",
      status: "tba",
    },
    {
      title: "Sustainability & CleanTech",
      description: "Innovate for a greener planet and sustainable future.",
      status: "tba",
    },
    {
      title: "EdTech & Social Impact",
      description: "Reimagine education, accessibility, and community-driven solutions.",
      status: "tba",
    },
    {
      title: "Cybersecurity & Privacy",
      description: "Build tools that protect data, identities, and digital infrastructure.",
      status: "tba",
    },
  ],

  // ── Timeline ───────────────────────────────────────────────
  timeline: [
    {
      phase: "Phase 1",
      title: "Registrations Open",
      date: "To Be Announced",
      description: "Team registrations go live. Early bird slots fill fast.",
    },
    {
      phase: "Phase 2",
      title: "Problem Statement Release",
      date: "To Be Announced",
      description: "Official problem statements and domains are published.",
    },
    {
      phase: "Phase 3",
      title: "Abstract Submission",
      date: "To Be Announced",
      description: "Teams submit their initial project abstract for review.",
    },
    {
      phase: "Phase 4",
      title: "Shortlisting Announcement",
      date: "To Be Announced",
      description: "Selected teams are notified and invited to the main event.",
    },
    {
      phase: "Phase 5",
      title: "MindHack 2.0 Hackathon",
      date: "To Be Announced",
      description: "The main hackathon event — 24 hours of building and innovation.",
    },
    {
      phase: "Phase 6",
      title: "Final Presentations & Awards",
      date: "To Be Announced",
      description: "Teams present to the jury. Winners are announced and celebrated.",
    },
  ],

  // ── Prizes ─────────────────────────────────────────────────
  prizes: [
    {
      key: "first",
      position: "FIRST PRIZE",
      tag: "1st Place",
      amount: "₹75,000",
      description: "Awarded to the overall champion team of MindHack 2.0.",
    },
    {
      key: "second",
      position: "SECOND PRIZE",
      tag: "2nd Place",
      amount: "₹45,000",
      description: "Awarded to the first runner-up team for outstanding innovation.",
    },
    {
      key: "third",
      position: "THIRD PRIZE",
      tag: "3rd Place",
      amount: "₹30,000",
      description: "Awarded to the second runner-up team for exceptional execution.",
    },
  ],

  // ── Registration ───────────────────────────────────────────
  registration: {
    isOpen: true,
    platform: "MindHack Portal",
    url: "register.html",
    fee: "To Be Announced",
  },

  // ── Sponsors ───────────────────────────────────────────────
  // Add confirmed sponsors below. Do NOT add placeholder/fake sponsors.
  // Supported categories: titleSponsor, goldSponsors, silverSponsors, communityPartners.
  // Each entry object supports:
  //   {
  //     name: "Sponsor Name",                 // Required: sponsor brand name
  //     logo: "logo.svg",                   // Required: logo image path or URL
  //     url: "https://example.com",           // Optional: official website URL
  //     category: "Title Sponsors",           // Optional: sponsor category label
  //     invert: false,                        // Optional: set true for dark-ink transparent logos
  //   }
  sponsors: {
    titleSponsor: [],
    goldSponsors: [],
    silverSponsors: [],
    communityPartners: [],
  },

  // ── Metro Train Towed Banner Sponsors ──────────────────────
  // Displayed inside the futuristic advertising banner towed behind the hero metro train.
  // Place logo files in the root folder alongside index.html and add/reorder entries here.
  metroSponsors: [
    { name: "Red Bull", logo: "red-bull.png" },
    { name: "Monster Energy", logo: "monster-energy.png" },
    { name: "Marvel", logo: "marvel.png" },
    { name: "Google", logo: "google.png" },
    { name: "Rockstar Games", logo: "rockstar-games.png" },
  ],

  // ── Organising Committee ───────────────────────────────────
  committee: [
    { role: "Faculty Coordinator", name: "To Be Announced", dept: "" },
    { role: "Student Coordinator", name: "To Be Announced", dept: "" },
    { role: "Technical Lead", name: "To Be Announced", dept: "" },
    { role: "Design Lead", name: "To Be Announced", dept: "" },
    { role: "Logistics Head", name: "To Be Announced", dept: "" },
    { role: "Marketing Head", name: "To Be Announced", dept: "" },
  ],

  // ── Contact ────────────────────────────────────────────────
  contact: {
    email: "contact@mindhack.dev",   // Official contact email
    phone: "+91 98765 43210",
    instagram: "https://instagram.com/mindhack.dev",
    linkedin: "https://linkedin.com/company/mindhack",
    twitter: "https://twitter.com/mindhack_dev",
    discord: "https://discord.gg/mindhack",
    website: "mindhack.dev",           // Official URL
  },

  // ── FAQ ────────────────────────────────────────────────────
  faqs: [
    {
      q: "Who can participate in MindHack 2.0?",
      a: "MindHack 2.0 is open to all undergraduate and postgraduate students. Participants must carry a valid college ID card. Inter-college and cross-department teams are welcome.",
    },
    {
      q: "What is the team size?",
      a: "Teams must have a minimum of 2 and a maximum of 5 members. Solo participation is not permitted.",
    },
    {
      q: "What is the registration fee?",
      a: "Registration details, including any fees, will be announced shortly. Keep an eye on our official channels.",
    },
    {
      q: "Do I need to know a specific technology stack?",
      a: "No. Teams are free to use any programming language, framework, or tool. What matters is your idea, execution, and impact.",
    },
    {
      q: "Will food and accommodation be provided?",
      a: "Details regarding meals and accommodation will be shared along with the official event announcement.",
    },
    {
      q: "What should I bring to the hackathon?",
      a: "Participants should bring their laptops, chargers, college ID, and any hardware required for their project. A complete checklist will be shared closer to the event date.",
    },
    {
      q: "How are projects evaluated?",
      a: "Projects are evaluated by a panel of industry experts on criteria including innovation, technical complexity, feasibility, impact, and presentation.",
    },
    {
      q: "Will there be mentors during the hackathon?",
      a: "Yes! MindHack 2.0 will feature experienced mentors from industry and academia to guide teams during the event.",
    },
  ],
};

// Make config globally accessible
window.MINDHACK_CONFIG = MINDHACK_CONFIG;
