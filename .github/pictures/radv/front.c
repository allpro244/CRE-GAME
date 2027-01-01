// A Vulkan driver in front of Mesa's RADV on a card that does not exist (RADV_FORCE_FAMILY): shaders and pipelines are really
// compiled for that card, all else does nothing. Each pipeline's own figures (instructions, cycles) go to $FRONT_LOG.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <vulkan/vulkan_core.h>
#include <vulkan/vk_icd.h>

static PFN_vkGetInstanceProcAddr real_gipa;
static PFN_vkGetInstanceProcAddr real_gpdpa;
static PFN_vkGetDeviceProcAddr real_gdpa;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static FILE *logf_;
static uint64_t serial = 0x1000;

static void open_real(void) {
	if (real_gipa) return;
	void *h = dlopen("/usr/lib/x86_64-linux-gnu/libvulkan_radeon.so", RTLD_NOW | RTLD_LOCAL);
	if (!h) { fprintf(stderr, "front: %s\n", dlerror()); abort(); }
	PFN_vkNegotiateLoaderICDInterfaceVersion neg = (void *)dlsym(h, "vk_icdNegotiateLoaderICDInterfaceVersion");
	uint32_t v = 5;
	if (neg) neg(&v);
	real_gipa = (void *)dlsym(h, "vk_icdGetInstanceProcAddr");
	real_gpdpa = (void *)dlsym(h, "vk_icdGetPhysicalDeviceProcAddr");
	const char *p = getenv("FRONT_LOG");
	logf_ = p ? fopen(p, "a") : stderr;
}

// ------------------------------------------------------------------ things that only need a name
struct Mem { uint64_t size; void *ptr; };
struct Buf { uint64_t size; };

static VkResult ok(void) { return VK_SUCCESS; }

static VkResult make4(void *dev, const void *info, const void *alloc, uint64_t *out) {
	*out = __sync_add_and_fetch(&serial, 16);
	return VK_SUCCESS;
}
static VkResult make_buffer(VkDevice d, const VkBufferCreateInfo *i, const void *a, uint64_t *out) {
	struct Buf *b = malloc(sizeof *b);
	b->size = i->size;
	*out = (uint64_t)(uintptr_t)b;
	return VK_SUCCESS;
}
static VkResult alloc_mem(VkDevice d, const VkMemoryAllocateInfo *i, const void *a, uint64_t *out) {
	struct Mem *m = calloc(1, sizeof *m);
	m->size = i->allocationSize;
	*out = (uint64_t)(uintptr_t)m;
	return VK_SUCCESS;
}
static void free_mem(VkDevice d, uint64_t h, const void *a) {
	struct Mem *m = (void *)(uintptr_t)h;
	if (!m) return;
	if (m->ptr) munmap(m->ptr, m->size);
	free(m);
}
static VkResult map_mem(VkDevice d, uint64_t h, VkDeviceSize off, VkDeviceSize size, VkFlags f, void **out) {
	struct Mem *m = (void *)(uintptr_t)h;
	if (!m->ptr) m->ptr = mmap(0, m->size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
	*out = (char *)m->ptr + off;
	return VK_SUCCESS;
}
static void req(VkMemoryRequirements *r, uint64_t size) { r->size = (size + 255) & ~255ull; r->alignment = 256; r->memoryTypeBits = 3; }
static void buf_req(VkDevice d, uint64_t b, VkMemoryRequirements *r) { req(r, ((struct Buf *)(uintptr_t)b)->size); }
static void buf_req2(VkDevice d, const VkBufferMemoryRequirementsInfo2 *i, VkMemoryRequirements2 *r) { req(&r->memoryRequirements, ((struct Buf *)i->buffer)->size); }
static void dev_buf_req(VkDevice d, const VkDeviceBufferMemoryRequirements *i, VkMemoryRequirements2 *r) { req(&r->memoryRequirements, i->pCreateInfo->size); }
static void img_req(VkDevice d, uint64_t b, VkMemoryRequirements *r) { req(r, 65536); }
static void img_req2(VkDevice d, const void *i, VkMemoryRequirements2 *r) { req(&r->memoryRequirements, 65536); }
static void sub_layout(VkDevice d, uint64_t i, const void *s, VkSubresourceLayout *l) { memset(l, 0, sizeof *l); l->rowPitch = 65536; l->size = 65536; }
static VkDeviceAddress address(VkDevice d, const void *i) { return 0x100000000ull; }
static VkResult queries(VkDevice d, uint64_t p, uint32_t first, uint32_t n, size_t size, void *out, VkDeviceSize stride, VkFlags f) { memset(out, 0, size); return VK_SUCCESS; }
static VkResult counter(VkDevice d, uint64_t s, uint64_t *v) { *v = ~0ull >> 1; return VK_SUCCESS; }

struct Cmd { uintptr_t magic; char rest[64]; };
static VkResult cmd_bufs(VkDevice d, const VkCommandBufferAllocateInfo *i, VkCommandBuffer *out) {
	for (uint32_t k = 0; k < i->commandBufferCount; k++) { struct Cmd *c = calloc(1, sizeof *c); c->magic = ICD_LOADER_MAGIC; out[k] = (void *)c; }
	return VK_SUCCESS;
}
static VkResult sets(VkDevice d, const VkDescriptorSetAllocateInfo *i, uint64_t *out) {
	for (uint32_t k = 0; k < i->descriptorSetCount; k++) out[k] = __sync_add_and_fetch(&serial, 16);
	return VK_SUCCESS;
}
static VkResult chain_images(VkDevice d, uint64_t c, uint32_t *n, uint64_t *out) {
	if (!out) { *n = 3; return VK_SUCCESS; }
	for (uint32_t k = 0; k < *n && k < 3; k++) out[k] = 0x900000 + k * 16;
	return VK_SUCCESS;
}
static VkResult acquire(VkDevice d, uint64_t c, uint64_t t, uint64_t s, uint64_t f, uint32_t *i) { *i = 0; return VK_SUCCESS; }
static VkResult acquire2(VkDevice d, const void *info, uint32_t *i) { *i = 0; return VK_SUCCESS; }

// ------------------------------------------------------------------ memory as a real card has it
static void fake_mem(VkPhysicalDeviceMemoryProperties *p) {
	memset(p, 0, sizeof *p);
	p->memoryHeapCount = 2;
	p->memoryHeaps[0].size = 16ull << 30; p->memoryHeaps[0].flags = VK_MEMORY_HEAP_DEVICE_LOCAL_BIT;
	p->memoryHeaps[1].size = 32ull << 30;
	p->memoryTypeCount = 2;
	p->memoryTypes[0].propertyFlags = VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT; p->memoryTypes[0].heapIndex = 0;
	p->memoryTypes[1].propertyFlags = VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT | VK_MEMORY_PROPERTY_HOST_CACHED_BIT; p->memoryTypes[1].heapIndex = 1;
}
static void mem_props(VkPhysicalDevice d, VkPhysicalDeviceMemoryProperties *p) { fake_mem(p); }
static void mem_props2(VkPhysicalDevice d, VkPhysicalDeviceMemoryProperties2 *p) { fake_mem(&p->memoryProperties); }

// ------------------------------------------------------------------ pipelines: compiled for real, then asked what they cost
static PFN_vkCreateGraphicsPipelines real_graphics;
static PFN_vkCreateComputePipelines real_compute;
static PFN_vkGetPipelineExecutablePropertiesKHR real_props;
static PFN_vkGetPipelineExecutableStatisticsKHR real_stats;
static PFN_vkCreateShaderModule real_module;

#define MODS 65536
static struct { uint64_t h; uint32_t size, hash; } mods[MODS];
static VkResult module(VkDevice d, const VkShaderModuleCreateInfo *i, const VkAllocationCallbacks *a, VkShaderModule *out) {
	VkResult r = real_module(d, i, a, out);
	uint32_t h = 2166136261u;
	for (size_t k = 0; k < i->codeSize / 4; k++) h = (h ^ i->pCode[k]) * 16777619u;
	uint64_t v = (uint64_t)*out;
	pthread_mutex_lock(&lock);
	for (uint32_t k = (v >> 4) % MODS, n = 0; n < MODS; n++, k = (k + 1) % MODS)
		if (!mods[k].h || mods[k].h == v) { mods[k].h = v; mods[k].size = i->codeSize; mods[k].hash = h; break; }
	pthread_mutex_unlock(&lock);
	return r;
}
static void mod_of(VkShaderModule m, uint32_t *size, uint32_t *hash) {
	uint64_t v = (uint64_t)m;
	*size = *hash = 0;
	for (uint32_t k = (v >> 4) % MODS, n = 0; n < MODS && mods[k].h; n++, k = (k + 1) % MODS)
		if (mods[k].h == v) { *size = mods[k].size; *hash = mods[k].hash; return; }
}
static void tell(VkDevice d, VkPipeline p, const char *head) {
	VkPipelineInfoKHR pi = {VK_STRUCTURE_TYPE_PIPELINE_INFO_KHR, 0, p};
	VkPipelineExecutablePropertiesKHR ex[8];
	uint32_t n = 8;
	for (int k = 0; k < 8; k++) ex[k] = (VkPipelineExecutablePropertiesKHR){VK_STRUCTURE_TYPE_PIPELINE_EXECUTABLE_PROPERTIES_KHR};
	if (!real_props || real_props(d, &pi, &n, ex) < 0) return;
	char line[8192]; int at = 0;
	for (uint32_t k = 0; k < n; k++) {
		VkPipelineExecutableInfoKHR ei = {VK_STRUCTURE_TYPE_PIPELINE_EXECUTABLE_INFO_KHR, 0, p, k};
		VkPipelineExecutableStatisticKHR st[64];
		uint32_t m = 64;
		for (int j = 0; j < 64; j++) st[j] = (VkPipelineExecutableStatisticKHR){VK_STRUCTURE_TYPE_PIPELINE_EXECUTABLE_STATISTIC_KHR};
		real_stats(d, &ei, &m, st);
		at += snprintf(line + at, sizeof line - at, "%s\t%s", head, ex[k].name);
		for (uint32_t j = 0; j < m && at < 7800; j++)
			if (st[j].format == VK_PIPELINE_EXECUTABLE_STATISTIC_FORMAT_UINT64_KHR) at += snprintf(line + at, sizeof line - at, "\t%s=%llu", st[j].name, (unsigned long long)st[j].value.u64);
		at += snprintf(line + at, sizeof line - at, "\n");
	}
	pthread_mutex_lock(&lock);
	fputs(line, logf_); fflush(logf_);
	pthread_mutex_unlock(&lock);
}
static int spec(char *to, int room, const VkSpecializationInfo *s) {
	int at = 0;
	if (s) for (uint32_t k = 0; k < s->mapEntryCount && at < room - 32; k++) {
		uint32_t v = 0;
		memcpy(&v, (const char *)s->pData + s->pMapEntries[k].offset, s->pMapEntries[k].size < 4 ? s->pMapEntries[k].size : 4);
		at += snprintf(to + at, room - at, "%u:%x,", s->pMapEntries[k].constantID, v);
	}
	return at;
}
static VkResult graphics(VkDevice d, VkPipelineCache c, uint32_t n, const VkGraphicsPipelineCreateInfo *i, const VkAllocationCallbacks *a, VkPipeline *out) {
	for (uint32_t k = 0; k < n; k++) {
		VkGraphicsPipelineCreateInfo g = i[k];
		g.flags |= VK_PIPELINE_CREATE_CAPTURE_STATISTICS_BIT_KHR;
		VkResult r = real_graphics(d, VK_NULL_HANDLE, 1, &g, a, &out[k]);
		if (r < 0) { fprintf(stderr, "front: a pipeline failed (%d)\n", r); return r; }
		char head[1600]; int at = snprintf(head, sizeof head, "G");
		for (uint32_t s = 0; s < g.stageCount; s++) {
			uint32_t size, hash; mod_of(g.pStages[s].module, &size, &hash);
			at += snprintf(head + at, sizeof head - at, " %c%u:%08x", g.pStages[s].stage == VK_SHADER_STAGE_FRAGMENT_BIT ? 'f' : 'v', size, hash);
		}
		at += snprintf(head + at, sizeof head - at, " color=%u spec=", g.pColorBlendState ? g.pColorBlendState->attachmentCount : 0);
		if (g.stageCount) spec(head + at, sizeof head - at, g.pStages[g.stageCount - 1].pSpecializationInfo);
		tell(d, out[k], head);
	}
	return VK_SUCCESS;
}
static VkResult compute(VkDevice d, VkPipelineCache c, uint32_t n, const VkComputePipelineCreateInfo *i, const VkAllocationCallbacks *a, VkPipeline *out) {
	for (uint32_t k = 0; k < n; k++) {
		VkComputePipelineCreateInfo g = i[k];
		g.flags |= VK_PIPELINE_CREATE_CAPTURE_STATISTICS_BIT_KHR;
		VkResult r = real_compute(d, VK_NULL_HANDLE, 1, &g, a, &out[k]);
		if (r < 0) return r;
		char head[1600]; uint32_t size, hash; mod_of(g.stage.module, &size, &hash);
		int at = snprintf(head, sizeof head, "C c%u:%08x spec=", size, hash);
		spec(head + at, sizeof head - at, g.stage.pSpecializationInfo);
		tell(d, out[k], head);
	}
	return VK_SUCCESS;
}

// ------------------------------------------------------------------ which of them answers
static const char *KEEP[] = {"vkCreateShaderModule", "vkDestroyShaderModule", "vkCreateDescriptorSetLayout", "vkDestroyDescriptorSetLayout", "vkCreatePipelineLayout",
	"vkDestroyPipelineLayout", "vkCreateRenderPass", "vkCreateRenderPass2", "vkCreateRenderPass2KHR", "vkDestroyRenderPass", "vkCreateSampler", "vkDestroySampler",
	"vkCreatePipelineCache", "vkDestroyPipelineCache", "vkGetPipelineCacheData", "vkMergePipelineCaches", "vkDestroyPipeline", "vkDestroyDevice", "vkGetDeviceQueue",
	"vkGetDeviceQueue2", "vkGetDescriptorSetLayoutSupport", "vkGetPipelineExecutablePropertiesKHR", "vkGetPipelineExecutableStatisticsKHR", 0};

#define IS(s) (!strcmp(name, s))
static PFN_vkVoidFunction device_fn(VkDevice dev, const char *name, PFN_vkVoidFunction real) {
	if (!real) return 0;
#define F(x) ((PFN_vkVoidFunction)(x))
	if (IS("vkCreateShaderModule")) { real_module = (void *)real; return F(module); }
	if (IS("vkCreateGraphicsPipelines")) { real_graphics = (void *)real; return F(graphics); }
	if (IS("vkCreateComputePipelines")) { real_compute = (void *)real; return F(compute); }
	for (int k = 0; KEEP[k]; k++) if (IS(KEEP[k])) return real;
	if (IS("vkCreateBuffer")) return F(make_buffer);
	if (IS("vkAllocateMemory")) return F(alloc_mem);
	if (IS("vkFreeMemory")) return F(free_mem);
	if (IS("vkMapMemory")) return F(map_mem);
	if (IS("vkGetBufferMemoryRequirements")) return F(buf_req);
	if (IS("vkGetBufferMemoryRequirements2") || IS("vkGetBufferMemoryRequirements2KHR")) return F(buf_req2);
	if (IS("vkGetDeviceBufferMemoryRequirements") || IS("vkGetDeviceBufferMemoryRequirementsKHR")) return F(dev_buf_req);
	if (IS("vkGetImageMemoryRequirements")) return F(img_req);
	if (IS("vkGetImageMemoryRequirements2") || IS("vkGetImageMemoryRequirements2KHR") || IS("vkGetDeviceImageMemoryRequirements") || IS("vkGetDeviceImageMemoryRequirementsKHR")) return F(img_req2);
	if (IS("vkGetImageSubresourceLayout")) return F(sub_layout);
	if (IS("vkGetBufferDeviceAddress") || IS("vkGetBufferDeviceAddressKHR")) return F(address);
	if (IS("vkGetQueryPoolResults")) return F(queries);
	if (IS("vkGetSemaphoreCounterValue") || IS("vkGetSemaphoreCounterValueKHR")) return F(counter);
	if (IS("vkAllocateCommandBuffers")) return F(cmd_bufs);
	if (IS("vkAllocateDescriptorSets")) return F(sets);
	if (IS("vkGetSwapchainImagesKHR")) return F(chain_images);
	if (IS("vkAcquireNextImageKHR")) return F(acquire);
	if (IS("vkAcquireNextImage2KHR")) return F(acquire2);
	if (!strncmp(name, "vkCreate", 8)) return F(make4);
	return F(ok);
}
static PFN_vkVoidFunction VKAPI_CALL my_gdpa(VkDevice dev, const char *name) {
	if (IS("vkGetDeviceProcAddr")) return F(my_gdpa);
	return device_fn(dev, name, real_gdpa(dev, name));
}
static PFN_vkCreateDevice real_device;
static VkResult create_device(VkPhysicalDevice p, const VkDeviceCreateInfo *i, const VkAllocationCallbacks *a, VkDevice *out) {
	VkDeviceCreateInfo c = *i;
	const char **ext = malloc((i->enabledExtensionCount + 1) * sizeof *ext);
	memcpy(ext, i->ppEnabledExtensionNames, i->enabledExtensionCount * sizeof *ext);
	ext[c.enabledExtensionCount++] = "VK_KHR_pipeline_executable_properties";
	c.ppEnabledExtensionNames = ext;
	VkPhysicalDevicePipelineExecutablePropertiesFeaturesKHR f = {VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PIPELINE_EXECUTABLE_PROPERTIES_FEATURES_KHR, (void *)c.pNext, VK_TRUE};
	c.pNext = &f;
	VkResult r = real_device(p, &c, a, out);
	if (r == VK_SUCCESS) {
		real_props = (void *)real_gdpa(*out, "vkGetPipelineExecutablePropertiesKHR");
		real_stats = (void *)real_gdpa(*out, "vkGetPipelineExecutableStatisticsKHR");
		if (!real_props) fprintf(stderr, "front: no pipeline figures\n");
	}
	return r;
}
static PFN_vkEnumerateDeviceExtensionProperties real_ext;

VKAPI_ATTR PFN_vkVoidFunction VKAPI_CALL vk_icdGetInstanceProcAddr(VkInstance inst, const char *name) {
	open_real();
	PFN_vkVoidFunction real = real_gipa(inst, name);
	if (!real) return 0;
	if (inst && !real_gdpa) real_gdpa = (void *)real_gipa(inst, "vkGetDeviceProcAddr");
	if (IS("vkGetDeviceProcAddr")) return F(my_gdpa);
	if (IS("vkCreateDevice")) { real_device = (void *)real; return F(create_device); }
	if (IS("vkGetPhysicalDeviceMemoryProperties")) return F(mem_props);
	if (IS("vkGetPhysicalDeviceMemoryProperties2") || IS("vkGetPhysicalDeviceMemoryProperties2KHR")) return F(mem_props2);
	if (strstr(name, "Instance") || strstr(name, "PhysicalDevice") || strstr(name, "Enumerate") || strstr(name, "Surface") || strstr(name, "DebugReport") || strstr(name, "DebugUtilsMessenger")) return real;
	return device_fn(0, name, real);
}
VKAPI_ATTR PFN_vkVoidFunction VKAPI_CALL vk_icdGetPhysicalDeviceProcAddr(VkInstance inst, const char *name) {
	open_real();
	if (IS("vkGetPhysicalDeviceMemoryProperties")) return F(mem_props);
	if (IS("vkGetPhysicalDeviceMemoryProperties2") || IS("vkGetPhysicalDeviceMemoryProperties2KHR")) return F(mem_props2);
	return real_gpdpa ? real_gpdpa(inst, name) : 0;
}
VKAPI_ATTR VkResult VKAPI_CALL vk_icdNegotiateLoaderICDInterfaceVersion(uint32_t *v) {
	open_real();
	if (*v > 5) *v = 5;
	return VK_SUCCESS;
}
