import { AppPageLayout } from "../../shared/layout/AppTopbar";
import { HOME_FEATURED_LABS, HOME_HERO_TITLE, HOME_LABS } from "../home/catalog";
import { HomeHero } from "../home/HomeHero";
import { HomeLabCatalog } from "../home/HomeLabCatalog";
import "../pages/home.css";

export function ShowcaseHomePage() {
  return (
    <AppPageLayout class="home-page" topbarProps={{ showHomeLink: false }}>
      <main class="page-content">
        <HomeHero
          eyebrow="COMPUTING LAB / 在线互动实验"
          labs={HOME_FEATURED_LABS}
          title={HOME_HERO_TITLE}
        />
        <section aria-label="全部实验">
          <HomeLabCatalog
            gridClass="home-catalog-reveal"
            hrefFor={(lab) => `/labs/${lab.id}`}
            labs={HOME_LABS}
          />
        </section>
      </main>
    </AppPageLayout>
  );
}
