import type OpenAI from "openai";

// The API supports custom WIDTHxHEIGHT dimensions and model-specific quality
// settings beyond the installed SDK's literal unions. Keep the configured
// values intact and let the API validate them for the selected image model.
export function imageGenerationOptions(defaultSize: string) {
  return {
    size: (process.env.OPENAI_IMAGE_SIZE?.trim() || defaultSize) as OpenAI.Images.ImageGenerateParams["size"],
    quality: (process.env.OPENAI_IMAGE_QUALITY?.trim() || "medium") as OpenAI.Images.ImageGenerateParams["quality"],
  };
}
