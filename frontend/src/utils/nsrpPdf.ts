// ============================================================
// Download the filled NSRP Form 1 (January 2017) as a PDF (also used for the PESO report PDF).
// The app asks the server for a short-lived download link (with the normal login), then opens it in the
// browser, which saves the PDF to the phone's Downloads. The PDF is the official form with the SAVED
// profile answers typed on it (backend: routes/nsrpPdf.js, services/nsrpPdf.js).
// On the PESO Admin website the file is downloaded directly instead: a new browser window opened after
// waiting for the server is often blocked as a pop-up.
// ============================================================
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { api, BASE_URL, getApiError } from '../api/client';

/** File name from the server's Content-Disposition header (readable when the website and API share a domain). */
function fileNameFrom(header: string | null, fallback: string) {
  const match = /filename="?([^";]+)"?/i.exec(header || '');
  return match ? match[1] : fallback;
}

async function downloadOnWeb(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileNameFrom(res.headers.get('Content-Disposition'), 'PESO-Link-MisOr.pdf');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}

/**
 * `linkPath`: '/nsrp-pdf/link' (job seeker, own form) or `/nsrp-pdf/link/${jobSeekerId}` (PESO Admin); also the
 * PESO report links (PDF or Excel). `body`: sent with the link request (the report's signature names).
 */
export async function downloadNsrpPdf(linkPath: string, body?: object): Promise<string | null> {
  try {
    const res = await api.post(linkPath, body);
    const url = `${BASE_URL}${res.data.url}`;
    if (Platform.OS === 'web') {
      try {
        await downloadOnWeb(url);
      } catch {
        return 'The file could not be downloaded. Please try again.';
      }
    } else {
      await WebBrowser.openBrowserAsync(url);
    }
    return null;
  } catch (err) {
    return getApiError(err);
  }
}
