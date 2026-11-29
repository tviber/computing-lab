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
          lede="先搭一段逻辑电路，再拆开一张位图文件头，最后训练一个垃圾短信分类器。每一步都在浏览器里完成，结果当场可见。"
          note="无需登录，所有实验直接开放。进度保存在当前浏览器，可随时回来继续。"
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
