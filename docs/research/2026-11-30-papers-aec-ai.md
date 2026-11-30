# 论文目录：AI 辅助建筑设计（arXiv，本地已下载）

- 抓取日期：2026-11-30
- 抓取脚本：`scripts/fetch-papers.mjs`，用法 `node scripts/fetch-papers.mjs "<主题>" --n=10`
- 目录索引由 `scripts/gen-paper-catalog.mjs` 生成，重抓后重跑即可
- PDF 位置：`outbox/papers/<主题>/<id>.pdf`；`outbox` 不入仓，元数据留在各自 `index.json`
- 筛选口径：只留平面生成 / 布局 / 体量 / BIM / 设计自动化这条线；关键词命中但主题跑偏的（天体物理、芯片 floorplanning、VLSI 布局）已剔除

## 平面生成（Floor plan generation）

> 查询 `floor plan generation`　抓取 2026-11-30

### Eliminating Rasterization: Direct Vector Floor Plan Generation with DiffPlanner

- 2025-08-19　cs.GR　`2508.13738v1`　[abs](https://arxiv.org/abs/2508.13738v1)　PDF `outbox/papers/floor-plan-generation/2508.13738v1.pdf`
- Shidong Wang, Renato Pajarola
- The boundary-constrained floor plan generation problem aims to generate the topological and geometric properties of a set of rooms within a given boundary. Recently, learning-based methods have made significant progress in generating realistic floor plans. How…

### HypergraphFormer: Learning Hypergraphs from LLMs for Editable Floor Plan Generation

- 2026-05-18　cs.LG　`2605.18932v2`　[abs](https://arxiv.org/abs/2605.18932v2)　PDF `outbox/papers/floor-plan-generation/2605.18932v2.pdf`
- Nikita Klimenko, Hesam Salehipour, Parham Eftekhar 等
- In this work, we propose HypergraphFormer, a novel and efficient approach to floor plan generation based on learning hypergraph representations with a large language model (LLM). The model is trained via supervised fine-tuning to generate a hypergraph-based te…

### MSD: A Benchmark Dataset for Floor Plan Generation of Building Complexes

- 2024-07-14　cs.CV　`2407.10121v3`　[abs](https://arxiv.org/abs/2407.10121v3)　PDF `outbox/papers/floor-plan-generation/2407.10121v3.pdf`
- Casper van Engelenburg, Fatemeh Mostafavi, Emanuel Kuhn 等
- Diverse and realistic floor plan data are essential for the development of useful computer-aided methods in architectural design. Today's large-scale floor plan datasets predominantly feature simple floor plan layouts, typically representing single-apartment d…

### Tell2Design: A Dataset for Language-Guided Floor Plan Generation

- 2023-11-27　cs.CL　`2311.15941v1`　[abs](https://arxiv.org/abs/2311.15941v1)　PDF `outbox/papers/floor-plan-generation/2311.15941v1.pdf`
- Sicong Leng, Yang Zhou, Mohammed Haroon Dupty 等
- We consider the task of generating designs directly from natural language descriptions, and consider floor plan generation as the initial research area. Language conditional generative models have recently been very successful in generating high-quality artist…

### Adapting HouseDiffusion for conditional Floor Plan generation on Modified Swiss Dwellings dataset

- 2023-12-06　cs.CV　`2312.03938v1`　[abs](https://arxiv.org/abs/2312.03938v1)　PDF `outbox/papers/floor-plan-generation/2312.03938v1.pdf`
- Emanuel Kuhn
- Automated floor plan generation has recently gained momentum with several methods that have been proposed. The CVAAD Floor Plan Auto-Completion workshop challenge introduced MSD, a new dataset that includes existing structural walls of the building as an addit…

### Directly from Alpha to Omega: Controllable End-to-End Vector Floor Plan Generation

- 2026-02-23　cs.GR　`2602.20377v1`　[abs](https://arxiv.org/abs/2602.20377v1)　PDF `outbox/papers/floor-plan-generation/2602.20377v1.pdf`
- Shidong Wang, Renato Pajarola
- Automated floor plan generation aims to create residential layouts by arranging rooms within a given boundary, balancing topological, geometric, and aesthetic considerations. The existing methods typically use a multi-step pipeline with intermediate representa…

### Mitigating Domain Shift in Conditioned Floor Plan Generation: Synthetic Pre-training for Data-Efficient Adaptation

- 2026-07-07　cs.CV　`2607.06483v2`　[abs](https://arxiv.org/abs/2607.06483v2)　PDF `outbox/papers/floor-plan-generation/2607.06483v2.pdf`
- Matthieu Ospici, Arnaud Gueze, Luc Bourrat 等
- Robustness to domain shift is a key requirement for floor plan generative models to be applicable beyond the single dataset they were trained on, as floor plans vary widely across regions due to distinct architectural cultures, spatial constraints, and constru…

### What a Comfortable World: Ergonomic Principles Guided Apartment Layout Generation

- 2026-04-09　cs.GR　`2604.08411v1`　[abs](https://arxiv.org/abs/2604.08411v1)　PDF `outbox/papers/floor-plan-generation/2604.08411v1.pdf`
- Piotr Nieciecki, Aleksander Plocharski, Przemyslaw Musialski
- Current data-driven floor plan generation methods often reproduce the ergonomic inefficiencies found in real-world training datasets. To address this, we propose a novel approach that integrates architectural design principles directly into a transformer-based…

## 平面理解与重建（Understanding / reconstruction）

> 查询 `ti:floorplan`　抓取 2026-11-30

### Audio-Visual Floorplan Reconstruction

- 2020-12-31　cs.CV　`2012.15470v1`　[abs](https://arxiv.org/abs/2012.15470v1)　PDF `outbox/papers/ti-floorplan/2012.15470v1.pdf`
- Senthil Purushwalkam, Sebastian Vicenc Amengual Gari, Vamsi Krishna Ithapu 等
- Given only a few glimpses of an environment, how much can we infer about its entire floorplan? Existing methods can map only what is visible or immediately apparent from context, and thus require substantial movements through a space to fully map it. We explor…

### WAFFLE: Multimodal Floorplan Understanding in the Wild

- 2024-12-01　cs.CV　`2412.00955v2`　[abs](https://arxiv.org/abs/2412.00955v2)　PDF `outbox/papers/ti-floorplan/2412.00955v2.pdf`
- Keren Ganon, Morris Alper, Rachel Mikulinsky 等
- Buildings are a central feature of human culture and are increasingly being analyzed with computational methods. However, recent works on computational building understanding have largely focused on natural imagery of buildings, neglecting the fundamental elem…

### Supercharging Floorplan Localization with Semantic Rays

- 2025-07-12　cs.CV　`2507.09291v2`　[abs](https://arxiv.org/abs/2507.09291v2)　PDF `outbox/papers/ti-floorplan/2507.09291v2.pdf`
- Yuval Grader, Hadar Averbuch-Elor
- Floorplans provide a compact representation of the building's structure, revealing not only layout information but also detailed semantics such as the locations of windows and doors. However, contemporary floorplan localization techniques mostly focus on match…

### Automated Generation of Dimensioned Rectangular Floorplans

- 2019-09-30　cs.CG　`1910.00081v1`　[abs](https://arxiv.org/abs/1910.00081v1)　PDF `outbox/papers/ti-floorplan/1910.00081v1.pdf`
- Nitant Upasani, Krishnendra Shekhawat, Garv Sachdeva
- This paper proposes a methodology for the automated construction of rectangular floorplans (RFPs) while addressing dimensional constraints and adjacency relations. Here, adjacency relations are taken in the form of a dimensionless rectangular arrangement (RA) …

### Plan2Scene: Converting Floorplans to 3D Scenes

- 2021-06-09　cs.CV　`2106.05375v1`　[abs](https://arxiv.org/abs/2106.05375v1)　PDF `outbox/papers/ti-floorplan/2106.05375v1.pdf`
- Madhawa Vidanapathirana, Qirui Wu, Yasutaka Furukawa 等
- We address the task of converting a floorplan and a set of associated photos of a residence into a textured 3D mesh model, a task which we call Plan2Scene. Our system 1) lifts a floorplan image to a 3D mesh model; 2) synthesizes surface textures based on the i…

## 住宅布局生成（House layout）

> 查询 `house layout generation`　抓取 2026-11-30

### House-GAN: Relational Generative Adversarial Networks for Graph-constrained House Layout Generation

- 2020-03-16　cs.CV　`2003.06988v1`　[abs](https://arxiv.org/abs/2003.06988v1)　PDF `outbox/papers/house-layout-generation/2003.06988v1.pdf`
- Nelson Nauata, Kai-Hung Chang, Chin-Yi Cheng 等
- This paper proposes a novel graph-constrained generative adversarial network, whose generator and discriminator are built upon relational architecture. The main idea is to encode the constraint into the graph structure of its relational networks. We have demon…

### CHOrD: Generation of Collision-Free, House-Scale, and Organized Digital Twins for 3D Indoor Scenes with Controllable Floor Plans and Optimal Layouts

- 2025-03-15　cs.CV　`2503.11958v1`　[abs](https://arxiv.org/abs/2503.11958v1)　PDF `outbox/papers/house-layout-generation/2503.11958v1.pdf`
- Chong Su, Yingbin Fu, Zheyuan Hu 等
- We introduce CHOrD, a novel framework for scalable synthesis of 3D indoor scenes, designed to create house-scale, collision-free, and hierarchically structured indoor digital twins. In contrast to existing methods that directly synthesize the scene layout as a…

### Graph Transformer GANs for Graph-Constrained House Generation

- 2023-03-14　cs.CV　`2303.08225v1`　[abs](https://arxiv.org/abs/2303.08225v1)　PDF `outbox/papers/house-layout-generation/2303.08225v1.pdf`
- Hao Tang, Zhenyu Zhang, Humphrey Shi 等
- We present a novel graph Transformer generative adversarial network (GTGAN) to learn effective graph node relations in an end-to-end fashion for the challenging graph-constrained house generation task. The proposed graph-Transformer-based generator includes a …

### Graph Transformer GANs with Graph Masked Modeling for Architectural Layout Generation

- 2024-01-15　cs.CV　`2401.07721v1`　[abs](https://arxiv.org/abs/2401.07721v1)　PDF `outbox/papers/house-layout-generation/2401.07721v1.pdf`
- Hao Tang, Ling Shao, Nicu Sebe 等
- We present a novel graph Transformer generative adversarial network (GTGAN) to learn effective graph node relations in an end-to-end fashion for challenging graph-constrained architectural layout generation tasks. The proposed graph-Transformer-based generator…

### House-GAN++: Generative Adversarial Layout Refinement Networks

- 2021-03-03　cs.CV　`2103.02574v1`　[abs](https://arxiv.org/abs/2103.02574v1)　PDF `outbox/papers/house-layout-generation/2103.02574v1.pdf`
- Nelson Nauata, Sepidehsadat Hosseini, Kai-Hung Chang 等
- This paper proposes a novel generative adversarial layout refinement network for automated floorplan generation. Our architecture is an integration of a graph-constrained relational GAN and a conditional GAN, where a previously generated layout becomes the nex…

### Intelligent Home 3D: Automatic 3D-House Design from Linguistic Descriptions Only

- 2020-03-01　cs.CV　`2003.00397v1`　[abs](https://arxiv.org/abs/2003.00397v1)　PDF `outbox/papers/house-layout-generation/2003.00397v1.pdf`
- Qi Chen, Qi Wu, Rui Tang 等
- Home design is a complex task that normally requires architects to finish with their professional skills and tools. It will be fascinating that if one can produce a house plan intuitively without knowing much knowledge about home design and experience of using…

## 户型空间功能（Space function datasets）

> 查询 `ti:apartment layout generation`　抓取 2026-11-30

### What a Comfortable World: Ergonomic Principles Guided Apartment Layout Generation

- 2026-04-09　cs.GR　`2604.08411v1`　[abs](https://arxiv.org/abs/2604.08411v1)　PDF `outbox/papers/ti-apartment-layout-generation/2604.08411v1.pdf`
- Piotr Nieciecki, Aleksander Plocharski, Przemyslaw Musialski
- Current data-driven floor plan generation methods often reproduce the ergonomic inefficiencies found in real-world training datasets. To address this, we propose a novel approach that integrates architectural design principles directly into a transformer-based…

### SAGC-A68: a space access graph dataset for the classification of spaces and space elements in apartment buildings

- 2023-07-10　cs.LG　`2307.04515v1`　[abs](https://arxiv.org/abs/2307.04515v1)　PDF `outbox/papers/ti-apartment-layout-generation/2307.04515v1.pdf`
- Amir Ziaee, Georg Suter
- The analysis of building models for usable area, building safety, and energy use requires accurate classification data of spaces and space elements. To reduce input model preparation effort and errors, automated classification of spaces and space elements is d…

### SFS-A68: a dataset for the segmentation of space functions in apartment buildings

- 2022-09-13　cs.CV　`2209.09094v1`　[abs](https://arxiv.org/abs/2209.09094v1)　PDF `outbox/papers/ti-apartment-layout-generation/2209.09094v1.pdf`
- Amir Ziaee, Georg Suter
- Analyzing building models for usable area, building safety, or energy analysis requires function classification data of spaces and related objects. Automated space function classification is desirable to reduce input model preparation effort and errors. Existi…

## 空间布局与交互式排布

> 查询 `spatial layout optimization floorplan`　抓取 2026-11-30

### RenoLayout: Unified Floorplan Renovation and Furniture Layout for Constraint-Aware Residential Design

- 2026-10-15　cs.CL　`2610.21366v1`　[abs](https://arxiv.org/abs/2610.21366v1)　PDF `outbox/papers/spatial-layout-optimization-floorplan/2610.21366v1.pdf`
- Jingguo Liu, Yuanqing Liu, Chong Zhang 等
- Residential design aims to transform existing homes into functional living spaces while satisfying diverse design preferences and physical constraints. However, existing floorplan generation methods typically assume empty building boundaries as input, whereas …

### Unified Vector Floorplan Generation via Markup Representation

- 2026-04-06　cs.CV　`2604.04859v1`　[abs](https://arxiv.org/abs/2604.04859v1)　PDF `outbox/papers/spatial-layout-optimization-floorplan/2604.04859v1.pdf`
- Kaede Shiohara, Toshihiko Yamasaki
- Automatic residential floorplan generation has long been a central challenge bridging architecture and computer graphics, aiming to make spatial design more efficient and accessible. While early methods based on constraint satisfaction or combinatorial optimiz…

### GenFloor: Interactive Generative Space Layout System via Encoded Tree Graphs

- 2021-02-20　cs.GR　`2102.10320v1`　[abs](https://arxiv.org/abs/2102.10320v1)　PDF `outbox/papers/spatial-layout-optimization-floorplan/2102.10320v1.pdf`
- Mohammad Keshavarzi, Mohammad Rahmani-Asl
- Automated floorplanning or space layout planning has been a long-standing NP-hard problem in the field of computer-aided design, with applications in integrated circuits, architecture, urbanism, and operational research. In this paper, we introduce GenFloor, a…

## LLM 与建筑设计

> 查询 `architectural design large language model`　抓取 2026-11-30

### Student Perceptions of Large Language Models Use in Self-Reflection and Design Critique in Architecture Studio

- 2026-01-19　cs.CY　`2602.00041v2`　[abs](https://arxiv.org/abs/2602.00041v2)　PDF `outbox/papers/architectural-design-large-language-model/2602.00041v2.pdf`
- Juan David Salazar Rodriguez, Sam Conrad Joyce, Nachamma Sockalingam 等
- This study investigates the integration of Large Language Models (LLMs) into the feedback mechanisms of the architectural design studio, shifting the focus from generative production to reflective pedagogy. Employing a mixed-methods approach with surveys and s…

## BIM / 规范检查 / LLM

> 查询 `building information modeling large language model`　抓取 2026-11-30

### Large Language Model-Driven Code Compliance Checking in Building Information Modeling

- 2025-06-25　cs.SE　`2506.20551v1`　[abs](https://arxiv.org/abs/2506.20551v1)　PDF `outbox/papers/building-information-modeling-large-language-mod/2506.20551v1.pdf`
- Soumya Madireddy, Lu Gao, Zia Din 等
- This research addresses the time-consuming and error-prone nature of manual code compliance checking in Building Information Modeling (BIM) by introducing a Large Language Model (LLM)-driven approach to semi-automate this critical process. The developed system…

### BIM-Edit: Benchmarking Large Language Models for IFC-Based Building Information Modeling

- 2026-06-18　cs.AI　`2606.20146v3`　[abs](https://arxiv.org/abs/2606.20146v3)　PDF `outbox/papers/building-information-modeling-large-language-mod/2606.20146v3.pdf`
- Bharathi Kannan Nithyanantham, Clemens Kujat, Tobias Sesterhenn 等
- Large language models (LLMs) are increasingly applied to computer-aided design (CAD) to generate design artifacts from textual instructions. In engineering practice, this requires more than creating new geometry, models must also understand existing scenes, ed…

### Using Large Language Models for the Interpretation of Building Regulations

- 2024-07-26　cs.CL　`2407.21060v1`　[abs](https://arxiv.org/abs/2407.21060v1)　PDF `outbox/papers/building-information-modeling-large-language-mod/2407.21060v1.pdf`
- Stefan Fuchs, Michael Witbrock, Johannes Dimyadi 等
- Compliance checking is an essential part of a construction project. The recent rapid uptake of building information models (BIM) in the construction industry has created more opportunities for automated compliance checking (ACC). BIM enables sharing of digital…

## 方案设计自动化

> 查询 `schematic design automation building`　抓取 2026-11-30

### Zero-shot Sequential Neuro-symbolic Reasoning for Automatically Generating Architecture Schematic Designs

- 2024-01-25　cs.AI　`2402.00052v1`　[abs](https://arxiv.org/abs/2402.00052v1)　PDF `outbox/papers/schematic-design-automation-building/2402.00052v1.pdf`
- Milin Kodnongbua, Lawrence H. Curtis, Adriana Schulz
- This paper introduces a novel automated system for generating architecture schematic designs aimed at streamlining complex decision-making at the multifamily real estate development project's outset. Leveraging the combined strengths of generative AI (neuro re…

## 体量与日照驱动设计

> 查询 `architectural massing generation`　抓取 2026-11-30

### Generating Daylight-driven Architectural Design via Diffusion Models

- 2024-04-20　cs.CV　`2404.13353v1`　[abs](https://arxiv.org/abs/2404.13353v1)　PDF `outbox/papers/architectural-massing-generation/2404.13353v1.pdf`
- Pengzhi Li, Baijuan Li
- In recent years, the rapid development of large-scale models has made new possibilities for interdisciplinary fields such as architecture. In this paper, we present a novel daylight-driven AI-aided architectural design method. Firstly, we formulate a method fo…

### LoD Sketch Extraction from Architectural Models Using Generative AI: Dataset Construction for Multi-Level Architectural Design Generation

- 2026-01-23　cs.CV　`2601.17095v1`　[abs](https://arxiv.org/abs/2601.17095v1)　PDF `outbox/papers/architectural-massing-generation/2601.17095v1.pdf`
- Xusheng Du, Athiwat Kongkaeo, Ye Zhang 等
- For architectural design, representation across multiple Levels of Details (LoD) is essential for achieving a smooth transition from conceptual massing to detailed modeling. However, traditional LoD modeling processes rely on manual operations that are time-co…

## 建筑三维重建

> 查询 `ti:3D building reconstruction`　抓取 2026-11-30

### GS4Buildings: Prior-Guided Gaussian Splatting for 3D Building Reconstruction

- 2025-08-10　cs.CV　`2508.07355v1`　[abs](https://arxiv.org/abs/2508.07355v1)　PDF `outbox/papers/ti-3D-building-reconstruction/2508.07355v1.pdf`
- Qilin Zhang, Olaf Wysocki, Boris Jutzi
- Recent advances in Gaussian Splatting (GS) have demonstrated its effectiveness in photo-realistic rendering and 3D reconstruction. Among these, 2D Gaussian Splatting (2DGS) is particularly suitable for surface reconstruction due to its flattened Gaussian repre…

### ARCH3D: Agentic Reconstruction of hierarCHical 3D building models

- 2026-11-26　cs.CV　`2611.36220v1`　[abs](https://arxiv.org/abs/2611.36220v1)　PDF `outbox/papers/ti-3D-building-reconstruction/2611.36220v1.pdf`
- Ruiqi Cui, Thor Vestergaard Christiansen, Morten R. Hannemose 等
- We introduce ARCH3D, a new method for generating hierarchical geometric 3D models of buildings from photographs using an AI agent. Our work is motivated by the increasing focus on recycling materials and repurposing rather than demolishing buildings. Both recy…

---

## 怎么加新的

`node scripts/fetch-papers.mjs "ti:floorplan" --n=10` → 新主题会落在新建的子目录；按需在 `scripts/gen-paper-catalog.mjs` 的 GROUPS 里补标题再重跑。
