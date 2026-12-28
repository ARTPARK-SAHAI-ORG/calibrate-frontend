import { render } from "@/test-utils";
import { OrganizationBootstrapper } from "../OrganizationBootstrapper";

const installOrgFetchInterceptorMock = jest.fn();

jest.mock("../../lib/fetchInterceptor", () => ({
  __esModule: true,
  installOrgFetchInterceptor: () => installOrgFetchInterceptorMock(),
}));

const loadPreferencesMock = jest.fn();
jest.mock("../../lib/preferences", () => ({
  __esModule: true,
  loadPreferences: (token: string) => loadPreferencesMock(token),
}));

let mockToken: string | null = null;
jest.mock("../../hooks/useAccessToken", () => ({
  __esModule: true,
  useAccessToken: () => mockToken,
}));

describe("OrganizationBootstrapper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockToken = null;
  });

  it("puts nothing on the page and starts sending the workspace with requests", () => {
    const { container } = render(<OrganizationBootstrapper />);
    expect(container).toBeEmptyDOMElement();
    expect(installOrgFetchInterceptorMock).toHaveBeenCalledTimes(1);
  });

  it("starts it once, however many times the page redraws", () => {
    const { rerender } = render(<OrganizationBootstrapper />);
    rerender(<OrganizationBootstrapper />);
    rerender(<OrganizationBootstrapper />);
    expect(installOrgFetchInterceptorMock).toHaveBeenCalledTimes(1);
  });

  it("reads preferences only once someone is signed in", () => {
    const { rerender } = render(<OrganizationBootstrapper />);
    expect(loadPreferencesMock).not.toHaveBeenCalled();
    mockToken = "tok";
    rerender(<OrganizationBootstrapper />);
    expect(loadPreferencesMock).toHaveBeenCalledWith("tok");
  });
});
