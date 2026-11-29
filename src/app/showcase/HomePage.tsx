import { AppPageLayout } from "../../shared/layout/AppTopbar";
import { AppLink } from "../../shared/ui/AppLink";
import { HOME_LABS } from "../home/catalog";
import { HomeHero } from "../home/HomeHero";
import { HomeLabCatalog } from "../home/HomeLabCatalog";
import "../pages/home.css";

export function ShowcaseHomePage() {
  return (
    <AppPageLayout class="home-page" topbarProps={{ showHomeLink: false }}>
      <main class="page-content">
        <HomeHero
          eyebrow="COMPUTING LAB / 在线互动实验"
          lede="搭一段逻辑电路、拆开一张位图文件头、训练一个垃圾短信分类器——每个实验都能在浏览器里直接观察结果。"
          note="无需登录，所有实验直接开放。进度保存在当前浏览器，可随时回来继续。"
          title="计算机怎么处理信息？"
        >
          <AppLink class="button button-primary" href="/labs/calculator">
            开始实现 ALU
          </AppLink>
        </HomeHero>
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
