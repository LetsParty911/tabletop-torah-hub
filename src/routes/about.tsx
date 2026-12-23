import { createFileRoute, Link } from "@tanstack/react-router";
import { IntroVideoCta } from "@/components/IntroVideoCta";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteLogoStacked } from "@/components/SiteLogo";
import { TFTT_ORIGINAL_EDITION_SERIES } from "@/lib/tftt-originals";

export const Route = createFileRoute("/about")({
  component: AboutPage,
  head: () => {
    const title = "About Torah For The Table | Weekly Divrei Torah";
    const description =
      "Torah For The Table is a nonprofit digital platform sharing weekly Divrei Torah for Shabbos and Yom Tov, with printable resources for children, families, and deeper Torah learning.";
    const url = "https://torahforthetable.com/about";
    const image = "https://torahforthetable.com/brand/f3-v2/social-share.jpg";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [{
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "AboutPage",
          "@id": url + "#about",
          url,
          name: title,
          description,
          isPartOf: { "@id": "https://torahforthetable.com/#website" },
          mainEntity: {
            "@type": "Organization",
            "@id": "https://torahforthetable.com/#organization",
            name: "Torah For The Table",
            legalName: "Torah For The Table Inc.",
            url: "https://torahforthetable.com/",
            nonprofitStatus: "https://schema.org/Nonprofit501c3",
          },
        }),
      }],
    };
  },
});

function AboutPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-3 py-5 sm:px-4 sm:py-8 md:px-8 md:py-14 space-y-6 sm:space-y-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <div className="text-center">
              <Link
                to="/"
                className="inline-block text-sm text-accent hover:text-primary transition-colors"
              >
                ← Back to Home
              </Link>
              <SiteLogoStacked className="mx-auto mt-6" />
              <h1 className="mt-4 font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-primary">
                About Torah For The Table
              </h1>
              <p className="mt-3 font-serif italic text-base sm:text-lg text-accent">
                A weekly collection for the Shabbos table.
              </p>
            </div>

            <IntroVideoCta placement="about" className="mx-auto mt-6 max-w-2xl text-left" />

            <div className="mt-8 space-y-5 font-serif text-base sm:text-lg text-foreground leading-relaxed max-w-2xl mx-auto">
              <p>
                <span className="font-semibold text-primary">Torah For The Table</span> is a nonprofit online Torah library offering nine original weekly Torah series and printable Divrei Torah for Shabbos and Yom Tov. We gather them in one quiet, uncluttered place so you can come to the table with something meaningful to share.
              </p>
              <p>
                Each week features a curated selection of downloadable PDFs, organized by parsha and
                Yom Tov, alongside a growing archive of earlier weeks. Our mission is to help
                individuals and families strengthen their connection to Torah by making meaningful
                learning easier to access, print, and bring to the Shabbos table — for children,
                families, and those looking for deeper Torah insights.
              </p>
            </div>

            <div className="mt-10 pt-8 border-t-2 border-accent/30 space-y-8 max-w-2xl mx-auto text-left">
              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">Nonprofit Status &amp; Organization Information</h2>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  TorahForTheTable.com is the official website of Torah For The Table Inc.,
                  a New Jersey nonprofit corporation recognized by the IRS as a 501(c)(3)
                  tax-exempt organization. We promote Torah learning through free religious
                  and educational materials, shared online and through community outreach.
                </p>
                <dl className="mt-4 space-y-2 font-serif text-base text-foreground leading-relaxed">
                  <div><dt className="inline font-semibold">Legal organization name: </dt><dd className="inline">Torah For The Table Inc.</dd></div>
                  <div><dt className="inline font-semibold">IRS registered name: </dt><dd className="inline">Torah For The Table</dd></div>
                  <div><dt className="inline font-semibold">Federal EIN (Charity ID): </dt><dd className="inline">42-3636540</dd></div>
                  <div><dt className="inline font-semibold">Registered organization address: </dt><dd className="inline">197 Spring Street, Passaic, NJ 07055, USA</dd></div>
                  <div><dt className="inline font-semibold">Official website: </dt><dd className="inline"><a href="https://torahforthetable.com" className="text-accent hover:text-primary underline">TorahForTheTable.com</a></dd></div>
                  <div><dt className="inline font-semibold">Organizational email: </dt><dd className="inline"><a href="mailto:hello@torahforthetable.com" className="text-accent hover:text-primary underline">hello@torahforthetable.com</a></dd></div>
                </dl>
                <p className="mt-3 font-serif text-base text-foreground leading-relaxed">
                  Official registration documents are available upon request for organizational verification.
                </p>
              </section>


              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">Frequently Asked Questions</h2>
                <h3 className="mt-3 font-serif text-lg font-semibold text-primary">What is Torah For The Table?</h3>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  Torah For The Table (torahforthetable.com) is the official online Torah library of Torah For The Table Inc., an independent New Jersey nonprofit. It publishes nine original weekly Torah series and curates printable Divrei Torah for children, families, and deeper learning. It is a website and nonprofit organization, not a book.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">Our Activities</h2>
                <ul className="mt-2 list-disc pl-6 space-y-1 font-serif text-base text-foreground leading-relaxed">
                  <li>Publishes weekly Torah resources</li>
                  <li>Organizes Divrei Torah from multiple respected sources</li>
                  <li>
                    Creates {TFTT_ORIGINAL_EDITION_SERIES.length === 9 ? "nine" : TFTT_ORIGINAL_EDITION_SERIES.length} original weekly series:
                    <ul className="mt-2 list-disc pl-5 space-y-1">
                      {TFTT_ORIGINAL_EDITION_SERIES.map((series) => <li key={series.id}>{series.title}</li>)}
                    </ul>
                  </li>
                  <li>Provides content for children, families, and deeper Torah learning</li>
                  <li>Helps visitors easily download and print materials before Shabbos</li>
                  <li>Supports Torah learning in homes, schools, synagogues, and communities</li>
                </ul>
                <p className="mt-3 font-serif text-base text-foreground leading-relaxed">
                  Materials from outside publishers are displayed with permission and proper
                  attribution.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">How We Curate the Library</h2>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  We distinguish our original publications from independently authored materials. We organize weekly selections by Parsha, audience and content so readers can find a suitable Dvar Torah. Publishers retain attribution, and readers and authors can use our contact page to flag corrections or suggest materials.
                </p>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  New to some of our terminology? Meforshim are Torah commentators, pesukim are verses, and Chazal refers to our Sages.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">Who We Serve</h2>
                <ul className="mt-2 list-disc pl-6 space-y-1 font-serif text-base text-foreground leading-relaxed">
                  <li>Individuals preparing for Shabbos</li>
                  <li>Parents and families</li>
                  <li>Children and students</li>
                  <li>Rabbis and educators</li>
                  <li>Synagogues, schools, and community organizations</li>
                  <li>Anyone seeking accessible Torah learning materials</li>
                </ul>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">Contact</h2>
                <div className="mt-2 font-serif text-base text-foreground leading-relaxed space-y-1">
                  <p>Torah For The Table Inc.</p>
                  <p>
                    Email:{" "}
                    <a
                      href="mailto:hello@torahforthetable.com"
                      className="text-accent hover:text-primary underline"
                    >
                      hello@torahforthetable.com
                    </a>
                  </p>
                  <p>Website: TorahForTheTable.com</p>
                </div>
                <p className="mt-3 font-serif text-base text-foreground leading-relaxed">
                  Its activities are operated for religious, charitable, and educational purposes.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">A Nonprofit Project</h2>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  Torah For The Table is a nonprofit Torah-distribution project. Third-party
                  publications remain the property of their respective publishers and are displayed
                  with permission and proper attribution in support of Harbatzas HaTorah.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">
                  Copyright &amp; Attribution
                </h2>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  All Divrei Torah, illustrations, and formatting shown on this site remain the
                  intellectual property of their original authors and publishers. Torah for the
                  Table does not claim ownership over any third-party publication. Each file is
                  posted in its original form; where a publisher's name or contact appears in the
                  PDF, that attribution is authoritative.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">Privacy Policy</h2>
                <div className="mt-2 font-serif text-base text-foreground leading-relaxed space-y-3">
                  <p>
                    The site collects an email address when you join the weekly notification list,
                    and uses site analytics for usage such as page views and downloads. First-party
                    analytics may include approximate network-derived country, state or region,
                    city, and postal code; this can be inaccurate, and the canonical analytics table
                    does not retain raw IP addresses. Emails are used to send the weekly
                    notification when new Divrei Torah are posted. Details are on the{" "}
                    <Link
                      to="/privacy"
                      className="text-accent underline hover:text-primary transition-colors"
                    >
                      Privacy Policy
                    </Link>{" "}
                    page.
                  </p>
                </div>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">
                  Publication Submissions
                </h2>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  Publishers and authors who would like their weekly Divrei Torah included are
                  warmly welcomed. Please send a sample PDF, your publication name, and your
                  distribution schedule (weekly / seasonal / occasional) through the{" "}
                  <Link to="/contact" className="text-accent hover:text-primary underline">
                    contact page
                  </Link>
                  . Submissions are reviewed for Torah content, source clarity, and print-ready
                  formatting before inclusion.
                </p>
              </section>

              <section>
                <h2 className="font-serif text-2xl font-bold text-primary">
                  Corrections &amp; Removal Requests
                </h2>
                <p className="mt-2 font-serif text-base text-foreground leading-relaxed">
                  If you are the publisher or author of a PDF hosted here and would like a
                  correction, updated version, or removal, please reach out through the{" "}
                  <Link to="/contact" className="text-accent hover:text-primary underline">
                    contact page
                  </Link>{" "}
                  and reference the parsha and publication name. Verified requests are honored
                  promptly — usually within a few days.
                </p>
              </section>

              <p className="text-muted-foreground text-sm sm:text-base pt-2">
                Have a Dvar Torah to share, a correction, or a suggestion?{" "}
                <Link to="/contact" className="text-accent hover:text-primary underline">
                  Get in touch
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        <SiteFooter />
      </div>
    </div>
  );
}
