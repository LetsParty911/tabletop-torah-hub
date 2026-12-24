// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import UploadPdfForm, { type UploadResult } from "@/components/admin/UploadPdfForm";
import { pdfSizeReview } from "@/lib/pdf-size-review";
import { PdfSizeReview } from "@/components/admin/PdfSizeReview";
import PdfListSection from "@/components/admin/PdfListSection";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: vi.fn() } } }));

// Focused tests for the two-action upload form: Upload & Publish (default
// submit) vs Save as Draft, busy/double-submit handling, and the persistent
// server-confirmed success message. No network, storage, or database calls.

function renderForm(overrides: Partial<React.ComponentProps<typeof UploadPdfForm>> = {}) {
  const props: React.ComponentProps<typeof UploadPdfForm> = {
    onSubmit: vi.fn((e: React.FormEvent) => e.preventDefault()),
    onSaveDraft: vi.fn(),
    uploadParshaReady: true,
    parshaKey: "Vayeira",
    onParshaChange: vi.fn(),
    canonicalPubs: [],
    titleFreeText: true,
    publicationId: "",
    onPublicationSelectValue: vi.fn(),
    onChooseFromPublications: vi.fn(),
    title: "Stories for the Shabbos Table",
    onTitleChange: vi.fn(),
    uploadAudience: "",
    onUploadAudienceChange: vi.fn(),
    uploadFormatType: "",
    onUploadFormatTypeChange: vi.fn(),
    showUploadDetails: false,
    onToggleDetails: vi.fn(),
    uploadDescription: "",
    onUploadDescriptionChange: vi.fn(),
    onFileInputChange: vi.fn(),
    busyAction: null,
    uploadResult: null,
    msg: null,
    ...overrides,
  };
  render(<UploadPdfForm {...props} />);
  return props;
}

afterEach(cleanup);

describe("UploadPdfForm actions", () => {
  it("shows Upload & Publish as the primary submit and Save as Draft as secondary, with no Published checkbox", () => {
    renderForm();
    const publish = screen.getByRole("button", { name: "Upload & Publish" });
    expect(publish.getAttribute("type")).toBe("submit");
    const draft = screen.getByRole("button", { name: "Save as Draft" });
    expect(draft.getAttribute("type")).toBe("button");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it.each(["Questions & Answers", "Illustrated Torah", "Puzzles & Activities", "Parsha Summaries", "Poetry on the Parsha", "Meforshim & Medrash", "Mixed Collections"])("offers %s in the expanded upload format dropdown", (format) => {
    const props = renderForm({ showUploadDetails: true });
    const option = screen.getByRole("option", { name: format }) as HTMLOptionElement;
    expect(option.value).toBe(format);
    fireEvent.change(option.parentElement!, { target: { value: format } });
    expect(props.onUploadFormatTypeChange).toHaveBeenCalledWith(format);
  });
  it("default form submit (Enter) triggers onSubmit (publish), not draft", () => {
    const props = renderForm();
    const form = document.querySelector("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onSaveDraft).not.toHaveBeenCalled();
  });

  it("Save as Draft triggers only onSaveDraft", () => {
    const props = renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Save as Draft" }));
    expect(props.onSaveDraft).toHaveBeenCalledTimes(1);
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("shows the renamed Chizkuni option even with legacy metadata", () => {
    renderForm({ titleFreeText: false, canonicalPubs: [{ id: "a247e4ef-b79f-4967-b2a8-8000c8278ecb", name: "Chizkuni Insights", publisher: null, default_audience: null, default_format_type: null, sort_order: 0, active: true }] });
    expect(screen.getByRole("option", { name: "Insights from the Chizkuni" }).getAttribute("value")).toBe("a247e4ef-b79f-4967-b2a8-8000c8278ecb");
    expect(screen.queryByRole("option", { name: "Chizkuni Insights" })).toBeNull();
  });
  it("warns before a free-text original is saved and directs the admin to the registered series", () => {
    renderForm({ title: "Parsha Pearls from the Ramban", publicationId: "" });
    expect(screen.getByRole("alert").textContent).toContain("Select \"Parsha Pearls from the Ramban\"");
  });
  it("does not show the warning for the correct series or an outside publication", () => {
    renderForm({ title: "Parsha Pearls from the Ramban", publicationId: "81b9fadd-3f96-43a2-b21d-6619567e8b1b" });
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    renderForm({ title: "Outside Torah Publication", publicationId: "" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("disables both buttons and shows publishing busy text while publishing", () => {
    renderForm({ busyAction: "publish" });
    const publish = screen.getByRole("button", { name: "Uploading & publishing…" });
    const draft = screen.getByRole("button", { name: "Save as Draft" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    expect((draft as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables both buttons and shows draft busy text while saving a draft", () => {
    renderForm({ busyAction: "draft" });
    const publish = screen.getByRole("button", { name: "Upload & Publish" });
    const draft = screen.getByRole("button", { name: "Saving draft…" });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    expect((draft as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("UploadPdfForm success confirmation", () => {
  const publishedResult: UploadResult = {
    id: "abc-123",
    title: "Stories for the Shabbos Table",
    parsha: "Vayeira",
    jewishYear: 5787,
    published: true,
  };

  it("published result shows status, title/parsha/year, and an Open PDF link to the real route", () => {
    renderForm({ uploadResult: publishedResult });
    expect(screen.getByText("Published — visible to readers")).toBeTruthy();
    expect(
      screen.getByText("Stories for the Shabbos Table · Parshas Vayeira · 5787"),
    ).toBeTruthy();
    const link = screen.getByRole("link", { name: "Open PDF" });
    expect(link.getAttribute("href")).toBe("/view/abc-123/pdf");
  });

  it("draft result says not visible to readers and offers no Open PDF link", () => {
    renderForm({ uploadResult: { ...publishedResult, published: false } });
    expect(screen.getByText("Saved as draft — not visible to readers")).toBeTruthy();
    expect(
      screen.getByText("Stories for the Shabbos Table · Parshas Vayeira · 5787"),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open PDF" })).toBeNull();
  });

  it("shows no success block when there is no result", () => {
    renderForm();
    expect(screen.queryByText(/visible to readers/)).toBeNull();
  });
});


describe("individual poetry upload titles", () => {
  it.each([
    "6a7d9744-96ef-4728-b329-eb7a4b2dba32",
    "3213db01-2e86-49bc-9ef1-16f977c02336",
  ])("offers an editable title for poetry slot %s", (publicationId) => {
    const props = renderForm({ publicationId, titleFreeText: false, title: "A New View" });
    const title = screen.getByRole("textbox", { name: /^This week's article title/ }) as HTMLInputElement;
    expect(title.value).toBe("A New View");
    expect(title.required).toBe(true);
    fireEvent.change(title, { target: { value: "The Wells" } });
    expect(props.onTitleChange).toHaveBeenCalledWith("The Wells");
  });
});

describe("PDF size advisory", () => {
  it("has no warning below 3 MB or with no selected file", () => {
    expect(pdfSizeReview(undefined)).toBeNull();
    expect(pdfSizeReview(2_999_999)).toBeNull();
    const { rerender } = render(<PdfSizeReview bytes={1_000_000} />);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<PdfSizeReview bytes={15_924_941} />);
    expect(screen.getByRole("status").textContent).toContain("Very large PDF: 15.9 MB");
    rerender(<PdfSizeReview bytes={null} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("warns before upload without blocking publication or draft", () => {
    const props = renderForm({ selectedFileBytes: 3_000_000, title: "Outside Torah Publication" });
    expect(screen.getByRole("status").textContent).toContain("Large PDF: 3.0 MB");
    expect((screen.getByRole("button", { name: "Upload & Publish" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Save as Draft" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.submit(document.querySelector("form")!);
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });
  it("labels the severe threshold exactly", () => {
    expect(pdfSizeReview(9_999_999)?.severity).toBe("review");
    expect(pdfSizeReview(10_000_000)?.severity).toBe("high");
  });
});

it("shows advisory warnings in the actual replacement editor without blocking Save", () => {
  const noop = vi.fn();
  const replacement = new File(["local fixture"], "replacement.pdf", { type: "application/pdf" });
  Object.defineProperty(replacement, "size", {value: 15_924_941});
  const props: React.ComponentProps<typeof PdfListSection> = {
    pdfs: [{id:"fixture",title:"Sample PDF",parsha_key:"Vayeira",subtitle:null,file_path:"fixture.pdf",published:true,jewish_year:5787,created_at:"2026-10-30",summary_quick:null,content_type:null}],
    showAllPdfs:true,onToggleShowAllPdfs:noop,yearFilter:"all",onYearFilterChange:noop,
    checklistParshaComparableKey:null,jewishYear:5787,toParshaComparableKey:v=>v,descBulk:{status:"idle"},onGenerateAllDescriptions:noop,
    editingPdfId:"fixture",onStartEditPdf:noop,onCancelEditPdf:noop,onToggle:noop,generatingSummaryId:null,onGenerateSummary:noop,onDelete:noop,
    replaceFile:replacement,onReplaceFileInputChange:noop,replacing:false,onReplacePdf:vi.fn(),
    recompressingId:null,recompressResult:null,onRecompressPdf:noop,
    editMetaTitle:"Sample PDF",onEditMetaTitleChange:noop,editMetaSubtitle:"",onEditMetaSubtitleChange:noop,
    editMetaDescription:"",onEditMetaDescriptionChange:noop,editMetaAudience:"",onEditMetaAudienceChange:noop,
    editMetaFeaturedSlot:"",onEditMetaFeaturedSlotChange:noop,editMetaContentType:"",onEditMetaContentTypeChange:noop,
    editMetaFormatType:"",onEditMetaFormatTypeChange:noop,editMetaPageCount:"",onEditMetaPageCountChange:noop,
    editMetaBadge:"",onEditMetaBadgeChange:noop,savingMeta:false,onSaveMeta:noop,
  };
  const { rerender } = render(<PdfListSection {...props}/>);
  expect(screen.getByRole("status").textContent).toContain("Very large PDF: 15.9 MB");
  fireEvent.click(screen.getByRole("button", {name:"Save replacement"}));
  expect(props.onReplacePdf).toHaveBeenCalledWith("fixture");
  rerender(<PdfListSection {...props} replacing={true}/>);
  expect((screen.getByRole("button", {name:"Saving…"}) as HTMLButtonElement).disabled).toBe(true);
  rerender(<PdfListSection {...props} replaceFile={null}/>);
  expect(screen.queryByRole("status")).toBeNull();
  expect((screen.getByRole("button", {name:"Save replacement"}) as HTMLButtonElement).disabled).toBe(true);
});
