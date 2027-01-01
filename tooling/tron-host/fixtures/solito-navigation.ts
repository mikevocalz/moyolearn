// dom-check stub: no Next/Expo router outside an app.
export const useRouter = () => ({ push() {}, replace() {}, back() {} });
export const usePathname = () => '/';
export const useSearchParams = () => new URLSearchParams();
export const useParams = () => ({});
