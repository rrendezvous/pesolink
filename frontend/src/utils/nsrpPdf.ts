// ============================================================
// Download the filled NSRP Form 1 (January 2017) as a PDF.
// The app asks the server for a short-lived download link (with the normal login), then opens it in the
// browser, which saves the PDF to the phone's Downloads. The PDF is the official form with the SAVED
// profile answers typed on it (backend: routes/nsrpPdf.js, services/nsrpPdf.js).
// ============================================================
import * as WebBrowser from 'expo-web-browser';
import { api, BASE_URL, getApiError } from '../api/client';

/** `linkPath`: '/nsrp-pdf/link' (job seeker, own form) or `/nsrp-pdf/link/${jobSeekerId}` (PESO Admin). */
export async function downloadNsrpPdf(linkPath: string): Promise<string | null> {
  try {
    const res = await api.post(linkPath);
    await WebBrowser.openBrowserAsync(`${BASE_URL}${res.data.url}`);
    return null;
  } catch (err) {
    return getApiError(err);
  }
}
