import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfContentSearch } from "./PdfContentSearch";
const mocks = vi.hoisted(() => ({ config: vi.fn(), search: vi.fn(), track: vi.fn() }));
vi.mock("@/lib/pdf-content-search.functions", () => ({ getPdfContentSearchConfig: mocks.config, searchPdfContent: mocks.search }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: mocks.track }));
vi.mock("@tanstack/react-router", () => ({ Link: ({children, params}: any) => <a href={"/view/"+params.id}>{children}</a> }));
vi.mock("./PublicationCardTracker", () => ({ PublicationCardTracker: ({ children }: any) => <article>{children}</article> }));
beforeEach(() => { vi.resetAllMocks(); mocks.config.mockResolvedValue({ enabled: true }); });
afterEach(cleanup);
describe("PDF content search pilot UI", () => {
  it("stays hidden when the release switch is off", async () => {
    mocks.config.mockResolvedValue({ enabled: false });
    render(<PdfContentSearch archiveSearch={{}} />);
    await waitFor(() => expect(mocks.config).toHaveBeenCalled());
    expect(screen.queryByText("Search inside our Divrei Torah")).toBeNull();
  });
  it("shows actual verified coverage without claiming all nine editions are searchable", async () => {
    mocks.config.mockResolvedValue({ enabled: true, searchableCount: 6 });
    render(<PdfContentSearch archiveSearch={{}} />);
    expect(await screen.findByText(/6 of 9 pilot editions searchable/)).toBeTruthy();
    expect(screen.getByText(/Some editions are awaiting indexing or review/)).toBeTruthy();
  });
  it("uses non-numeric coverage wording when coverage is unavailable", async () => {
    mocks.config.mockResolvedValue({ enabled: true, searchableCount: null });
    render(<PdfContentSearch archiveSearch={{}} />);
    expect(await screen.findByText(/Replaced or withdrawn editions may be temporarily excluded/)).toBeTruthy();
    expect(screen.queryByText(/of 9 pilot editions searchable/)).toBeNull();
  });
  it("returns page matches and records the correct search mode", async () => {
    mocks.search.mockResolvedValue({ status:"ok", hits:[{id:"0f80d083-0969-4f2d-8cc2-0900ba92c0fd",title:"In the Margins",pageNumbers:[1,3]}] });
    render(<PdfContentSearch archiveSearch={{}} />);
    const input = await screen.findByRole("searchbox", {name:"Search inside PDFs"});
    fireEvent.change(input,{target:{value:"grain famine"}});
    fireEvent.click(screen.getByRole("button",{name:"Search content"}));
    expect(await screen.findByText("Matching pages: 1, 3")).toBeTruthy();
    expect(mocks.search).toHaveBeenCalledWith({data:{query:"grain famine"}});
    expect(mocks.track).toHaveBeenCalledWith("search",{metadata:{query:"grain famine",result_count:1,search_mode:"pdf_content_pilot"}});
  });
  it("never reports an outage or unsupported query as a zero-result search", async () => {
    mocks.search.mockResolvedValue({status:"unavailable",hits:[]});
    render(<PdfContentSearch archiveSearch={{}} />);
    const input = await screen.findByRole("searchbox");
    fireEvent.change(input,{target:{value:"יוסף"}});
    fireEvent.click(screen.getByRole("button",{name:"Search content"}));
    expect(await screen.findByText(/This pilot supports English text only/)).toBeTruthy();
    expect(mocks.search).not.toHaveBeenCalled();
    fireEvent.change(input,{target:{value:"Yosef"}});
    fireEvent.click(screen.getByRole("button",{name:"Search content"}));
    expect(await screen.findByText(/Content search is temporarily unavailable/)).toBeTruthy();
    expect(mocks.track).not.toHaveBeenCalled();
  });
});
