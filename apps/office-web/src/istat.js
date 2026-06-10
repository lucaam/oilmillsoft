/**
 * ISTAT lookup utilities for province and country autocomplete
 */

import { getApiConfig } from "./config.js";

const config = getApiConfig();

/**
 * Fetch list of Italian provinces with optional search filter
 */
export async function fetchProvinces(search = "") {
  try {
    const url = new URL(`${config.api.base}/istat/provinces/`);
    if (search) {
      url.searchParams.set("search", search);
    }
    const response = await fetch(url);
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error("Error fetching provinces:", error);
    return [];
  }
}

/**
 * Fetch list of countries with optional search filter
 */
export async function fetchCountries(search = "") {
  try {
    const url = new URL(`${config.api.base}/istat/countries/`);
    if (search) {
      url.searchParams.set("search", search);
    }
    const response = await fetch(url);
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error("Error fetching countries:", error);
    return [];
  }
}

/**
 * Get details for a specific province
 */
export async function fetchProvinceDetail(code) {
  try {
    const response = await fetch(`${config.api.base}/istat/provinces/${code}/`);
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error("Error fetching province detail:", error);
    return null;
  }
}
