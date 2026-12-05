// Shared app state (current user + profile).
export const state = {
  user: null,     // Firebase auth user
  profile: null,  // users/{uid} doc + id
};
export const navigate = (path) => { location.hash = "#" + path; };
