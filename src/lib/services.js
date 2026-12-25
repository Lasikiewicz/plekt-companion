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

// Shown before the first read of each service, which waits until the user accepts it. The user agreed the
// exact text. Raise the version when its meaning changes, and everyone is asked again.
export const WARNING_VERSION = 1;
export const WARNING = "Companion is not made or approved by Netflix or Amazon. It reads your own watch history from their websites automatically. Their terms do not allow automated tools, so they could block or restrict your account. It reads slowly to reduce load, but this does not remove the risk. Turn it on only if you accept that.";
export const hasAccepted = (settings, service) => settings.accepted?.[service] === WARNING_VERSION;

export const sitePattern = (site) => `${site}/*`;
export const historyUrl = (service, site) => `${site}${SERVICES[service].historyPath(site)}`;
