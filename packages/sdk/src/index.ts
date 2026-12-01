import { ClubRosterClient, defaultClient } from "./client.js";
import { openLoginModal, registerClubRosterComponents } from "./components.js";

const api = { ClubRosterClient, defaultClient, openLoginModal, registerClubRosterComponents };

if (typeof window !== "undefined") {
  registerClubRosterComponents();
  (window as unknown as { ClubRosterSDK?: typeof api }).ClubRosterSDK = api;
}

export { ClubRosterClient, defaultClient, openLoginModal, registerClubRosterComponents };
