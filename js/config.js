// ─────────────────────────────────────────────────────────────
//  PROJECT — configuration
//  1) Paste your Firebase web app config below
//     (Firebase console → Project settings → General → Your apps → Web app)
// ─────────────────────────────────────────────────────────────
export const firebaseConfig = {
  apiKey: "AIzaSyDd0phTn315_V1kil9sGMzxomD1sVw8vdc",
  authDomain: "networking-cbec3.firebaseapp.com",
  projectId: "networking-cbec3",
  storageBucket: "networking-cbec3.firebasestorage.app",
  messagingSenderId: "877382014126",
  appId: "1:877382014126:web:b4dd553134afacb0d4093f",
  measurementId: "G-4EBNSLT9KX",
};

// false = free Spark plan, no credit card. Photos are compressed and saved in Firestore,
// and scripts are shared as links (Google Drive, Dropbox…).
// true = use Firebase Storage (needs the Blaze plan): full-size photos + PDF uploads.
export const USE_STORAGE = false;

// Founder badge — your Firebase user ID (Firebase console → Authentication → Users → "User UID").
// Only accounts listed here get the badge, and nobody can add themselves from the site.
export const FOUNDERS = ["FcSsT0OuP5bYyudX2FEqbl2Ex502"];

// Phone notifications (free). Leave as is until you've done the setup steps:
//   workerUrl = your Cloudflare Worker address,  vapidKey = Firebase → Project settings → Cloud Messaging → Web Push certificates → Key pair
export const PUSH = {
  workerUrl: "https://project-push.vfx-796.workers.dev",
  vapidKey: "BBqioBSh9iepb3z9cKM2KseNf6vwmnUqYFTTkFwNRcxg8a7_l8WJTaOxjV7OtnyWU4C36eB0NuF6imFi6w959ys",
};

export const SITE = {
  name: "Project",
  tagline: "The social network for filmmakers and actors.",
};

// Leave empty to let anyone sign up.
// Put email domain(s) here to restrict sign-ups, e.g. ["myschool.edu"].
export const ALLOWED_EMAIL_DOMAINS = [];

// Suggestions shown when people type a city (they can type any city)
export const CITIES = [
  "New York", "Los Angeles", "Atlanta", "Chicago", "Miami", "Austin", "Toronto", "Vancouver",
  "London", "Paris", "Berlin", "Tbilisi", "Istanbul", "Mumbai", "Seoul", "Tokyo", "Sydney", "Online",
];

export const CRAFTS = [
  "Director", "Writer", "Producer", "AD", "DP", "Camera Op", "1st AC", "2nd AC",
  "Gaffer", "Grip", "Sound", "Editor", "Colorist", "VFX", "Production Design",
  "Art Dept", "Costume", "Makeup", "Actor", "Composer", "Photographer", "PA",
];

export const PROJECT_TYPES = ["Short", "Thesis", "Feature", "Music Video", "Commercial", "Documentary", "Web Series", "Photo Shoot"];

export const COMPENSATION = ["Credit only", "Meals + credit", "Copy + credit", "Paid"];

// Channels every new server starts with
export const DEFAULT_CHANNELS = ["general", "off-topic"];
export const PROJECT_CHANNELS = ["general", "scheduling", "shot-list", "locations", "casting", "files"];
