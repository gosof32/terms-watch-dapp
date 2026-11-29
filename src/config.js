// Terms Watch contract on GenLayer Studionet.
// Override with VITE_CONTRACT_ADDRESS to point the app at your own deployment.
// The default is the reference deployment from gosof32/genlayer-terms-watch.
export const DEFAULT_CONTRACT = "0xfC43bB6bE40Ca7F923C70647EE203912bA3df124";
export const CONTRACT_ADDRESS = ((import.meta.env?.VITE_CONTRACT_ADDRESS ?? "").trim() || DEFAULT_CONTRACT);
export const NETWORK = "studionet";
export const CHAIN_ID = 61999;
export const CHAIN_ID_HEX = "0xF22F"; // 61999
export const RPC_URL = "https://studio.genlayer.com/api";
export const EXPLORER_BASE = "https://explorer-studio.genlayer.com";
export const CONTRACT_REPO = "https://github.com/gosof32/genlayer-terms-watch";
export const APP_REPO = "https://github.com/gosof32/terms-watch-dapp";
