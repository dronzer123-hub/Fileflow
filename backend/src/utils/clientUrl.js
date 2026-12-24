// Where the front end lives: used in emailed links and after Google sign-in. Never taken from the request.
export const clientUrl = () => (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
