import { ClubRosterClient, defaultClient } from "./client.js";
import { openLoginModal, registerClubRosterComponents } from "./components.js";

if (typeof window !== "undefined") {
  registerClubRosterComponents();
}

export { ClubRosterClient, defaultClient, openLoginModal, registerClubRosterComponents };
