# 芯练 · AI大模型与芯片面试

共20章、112小节、2150道题，版本 `knowledge-v7-zhihu`。保留原2135题的题号、题文和单段速记/讲解，新增15项推理与部署知识补充。

百度岗位入口：https://guanghong-wu.github.io/chipprep-interview/?v=knowledge-v7-zhihu#job=baidu-training

知乎专题直达：https://guanghong-wu.github.io/chipprep-interview/?v=knowledge-v7-zhihu#job=baidu-training&level=article&dimension=all

知乎来源《AI Infra 面试问题QA 总结——大模型推理》，作者张朱墨，编辑于2026-04-25。原文编号Q1—Q51及Q53，共52问，没有Q52；去重为43项练习，28项复用已有知识，15项补齐缺口。新内容涵盖带KV缓存的MHA、FlashAttention1—4、不规则Mask、FlowMatching量化、H2D、存储层次、RMSNorm优化、NCU诊断、延迟与占用、Blackwell型号、PyTorch分配器及自定义算子、llama.cpp批处理与K-Quant。

在同一百度入口点击“知乎推理补充”即可学习，输入“知乎Q15”可精准查找。专题视图按合并问法显示统一的单段回答和讲解，完整详细内容按子主题复用旧解析；其他范围仍显示原问题。新旧练习沿用同一题号的本机记录，不重复清空草稿。

百度核心96题保持，岗位相关扩展至414题。普通20题模拟自测兼顾JD能力并纳入知乎补充；选择知乎范围后可只从对应43项练习中抽20题。先答后看，成绩由用户自评。原有仓库全量1334题、8道JD设计题、48题面经、60题基础和岗位关键词专题继续保留。

官方J107176 JD及4篇百度相邻岗位面经仍有独立出处。知乎文章未声明具体公司，作为推理知识补充，不冒充同岗已考原题或统计题频；题目来源、原编号与映射见 `sources/zhihu-inference.html`。解析按官方文档和原论文独立整理，不复制知乎长答案。llama.cpp相关新解析锁定2026-12-03提交59b716523f1ba73be12a9f0f51eb4c072b7fa523。

新缓存MHA及K-Quant等教学实现做了CPU正确性检查。没有声称GPU内核或性能实测；本机PyTorch2.0未验证的现代opcheck/compile/CUDA路径在解析中明确说明。原库代码与答案未重新改写。

纯静态站，无外部字体、CDN脚本或在线模型API。`questions.json` 保存题目、来源和专题映射，`answers.json` 保存单段回答与讲解，`details/*.json` 保存完整解析。原文PDF及外部链接需联网；首次缓存完成后题库与详细解析可离线阅读。

草稿、收藏和掌握情况保存在当前浏览器；换设备可在练习记录中导出、导入。继续使用 `chipprep-progress-v1`，不上传个人回答。GitHub Pages从main根目录发布，公开仓库只含静态运行文件，不包含账号凭据、浏览器页面快照或个人学习记录。
