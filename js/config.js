// ─────────────────────────────────────────────────────────────
//  CALLSHEET — configuration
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

export const SITE = {
  name: "Callsheet",
  school: "NYFA",
  tagline: "Crew up. Cast up. Roll.",
};

// Leave empty to let anyone sign up.
// Put your school's email domain(s) here to lock it to students, e.g. ["nyfa.edu"].
// (Also uncomment the matching line in firestore.rules so it's enforced server-side.)
export const ALLOWED_EMAIL_DOMAINS = [];

export const CAMPUSES = ["New York", "Los Angeles", "South Beach", "Online", "Other"];

export const PROGRAMS = [
  "Filmmaking", "Acting for Film", "Cinematography", "Producing", "Screenwriting",
  "Documentary", "3D Animation & VFX", "Photography", "Broadcast Journalism",
  "Game Design", "Musical Theatre", "Entertainment Media", "Other",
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
