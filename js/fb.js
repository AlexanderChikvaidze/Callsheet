// Firebase setup + re-exports, so the rest of the app imports from one place.
// To upgrade the SDK, change V.
const V = "10.14.1";
const base = `https://www.gstatic.com/firebasejs/${V}`;

const { initializeApp } = await import(`${base}/firebase-app.js`);
const A = await import(`${base}/firebase-auth.js`);
const F = await import(`${base}/firebase-firestore.js`);
const S = await import(`${base}/firebase-storage.js`);
const { firebaseConfig, USE_STORAGE } = await import("./config.js");

export const app = initializeApp(firebaseConfig);
export const auth = A.getAuth(app);
export const db = F.getFirestore(app);
export const storage = S.getStorage(app);

export const {
  GoogleAuthProvider, signInWithPopup, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider, deleteUser,
  sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged, signOut, updateProfile,
} = A;

export const {
  collection, collectionGroup, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, limitToLast, startAfter, serverTimestamp, arrayUnion, arrayRemove,
  increment, runTransaction, writeBatch, deleteField,
} = F;

const { ref, uploadBytesResumable, getDownloadURL } = S;

/**
 * Upload a Blob/File. Resolves with a URL to store in Firestore.
 * Without Storage (free plan), images become compact data URLs saved inside the document.
 */
export function uploadFile(path, file, onProgress) {
  if (!USE_STORAGE) return inlineFile(file, onProgress);
  const task = uploadBytesResumable(ref(storage, path), file, { contentType: file.type || "application/octet-stream" });
  return new Promise((resolve, reject) => {
    task.on(
      "state_changed",
      (s) => onProgress?.(s.totalBytes ? s.bytesTransferred / s.totalBytes : 0),
      reject,
      async () => resolve(await getDownloadURL(task.snapshot.ref)),
    );
  });
}

async function inlineFile(file, onProgress) {
  if (!file.type.startsWith("image/")) throw new Error("File uploads need Firebase Storage. Paste a link instead.");
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  if (url.length > 800000) throw new Error("That image is too large. Try a smaller one.");
  onProgress?.(1);
  return url;
}
