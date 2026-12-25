// The services Companion can read. sites are the addresses a service's own website has; the user
// picks one, and only that one is asked for. The ids are the ones Plekt uses.
export const SERVICES = {
  netflix: { name: "Netflix", sites: ["https://www.netflix.com"], historyPath: () => "/settings/viewed" },
  primevideo: {
    name: "Prime Video",
    sites: ["https://www.primevideo.com", "https://www.amazon.com", "https://www.amazon.co.uk", "https://www.amazon.de", "https://www.amazon.co.jp"],
    // On an Amazon shop address, Prime Video sits under /gp/video.
    historyPath: (site) => `${site.includes("amazon.") ? "/gp/video" : ""}/settings/watch-history`,
  },
};
export const SERVICE_IDS = Object.keys(SERVICES);

export const sitePattern = (site) => `${site}/*`;
export const historyUrl = (service, site) => `${site}${SERVICES[service].historyPath(site)}`;
