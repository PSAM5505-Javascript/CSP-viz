export const CONFIG = {
  hfDataset: import.meta.env.VITE_HF_DATASET || "larawashington/csp-ethnobotany",
  rendersBaseUrl:
    import.meta.env.VITE_RENDERS_BASE_URL ||
    "https://huggingface.co/datasets/larawashington/csp-plant-renders/resolve/main",
  hfToken: import.meta.env.VITE_HF_TOKEN || "",
  hfHubBase: "https://huggingface.co/datasets",
  hfDatasetsServer: "https://datasets-server.huggingface.co",
};

export const EDGE_KINDS = {
  shared_use: { label: "Shared Use", color: "#3d6b47" },
  co_ingredient: { label: "Co-Ingredient", color: "#a65437" },
  family: { label: "Botanical Family", color: "#4e6386" },
  region: { label: "Shared Region", color: "#8a6d3b" },
};
