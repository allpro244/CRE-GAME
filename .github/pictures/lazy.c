// A Vulkan layer for taking pictures with the software renderer. Godot builds, for every surface, a large stand-in pipeline
// ("ubershader") for each pass it might ever be drawn in, and then the exact one it really uses. In the software renderer each of
// them keeps the whole shader in memory. Here the stand-ins are never built: what would be drawn with one is left out until the
// exact pipeline is ready. Every frame that left something out is counted in $LAZY_STATUS, so a picture is only kept when none did.
#define _GNU_SOURCE
#include <fcntl.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include <vulkan/vulkan_core.h>

#define LOADER_INSTANCE_CREATE_INFO 47
#define LOADER_DEVICE_CREATE_INFO 48
#define EXPORT __attribute__((visibility("default")))

typedef PFN_vkVoidFunction (VKAPI_PTR *PFN_gpdpa)(VkInstance, const char *);
typedef struct ILink { struct ILink *pNext; PFN_vkGetInstanceProcAddr gipa; PFN_gpdpa gpdpa; } ILink;
typedef struct { VkStructureType sType; const void *pNext; int function; union { ILink *link; void *p; } u; } ICreate;
typedef struct DLink { struct DLink *pNext; PFN_vkGetInstanceProcAddr gipa; PFN_vkGetDeviceProcAddr gdpa; } DLink;
typedef struct { VkStructureType sType; const void *pNext; int function; union { DLink *link; void *p; } u; } DCreate;
typedef struct { int sType; void *pNext; uint32_t version; PFN_vkGetInstanceProcAddr gipa; PFN_vkGetDeviceProcAddr gdpa; PFN_gpdpa gpdpa; } Negotiate;

static PFN_vkGetInstanceProcAddr next_gipa;
static PFN_gpdpa next_gpdpa;
static PFN_vkGetDeviceProcAddr next_gdpa;
static VkInstance the_instance;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;

// what the outside can read: frames shown, draws left out in all, the last frame with one, stand-ins asked for, pipelines built
static uint64_t none[8], *status = none;

#define N(name) static PFN_vk##name next_##name
N(CreatePipelineLayout); N(CreateGraphicsPipelines); N(DestroyPipeline); N(CmdBindPipeline); N(CmdDraw); N(CmdDrawIndexed);
N(CmdDrawIndirect); N(CmdDrawIndexedIndirect); N(CmdDrawIndirectCount); N(CmdDrawIndexedIndirectCount); N(QueuePresentKHR);
N(BeginCommandBuffer); N(SetDebugUtilsObjectNameEXT);

// ---- the layouts a stand-in has: 4 sets, and more than 16 bytes of push constants (the exact ones have 16)
#define LAYOUTS 65536
static uint64_t layouts[LAYOUTS];      // (open addressing)
static void remember(uint64_t h) {
	pthread_mutex_lock(&lock);
	uint32_t i = (uint32_t)((h >> 4) * 2654435761u) % LAYOUTS;
	while (layouts[i] && layouts[i] != h) i = (i + 1) % LAYOUTS;
	layouts[i] = h;
	pthread_mutex_unlock(&lock);
}
static int known(uint64_t h) {
	uint32_t i = (uint32_t)((h >> 4) * 2654435761u) % LAYOUTS;
	while (layouts[i]) { if (layouts[i] == h) return 1; i = (i + 1) % LAYOUTS; }
	return 0;
}

static VKAPI_ATTR VkResult VKAPI_CALL l_CreatePipelineLayout(VkDevice d, const VkPipelineLayoutCreateInfo *c, const VkAllocationCallbacks *a, VkPipelineLayout *out) {
	VkResult r = next_CreatePipelineLayout(d, c, a, out);
	if (r == VK_SUCCESS && c->setLayoutCount >= 4 && c->pushConstantRangeCount == 1 && c->pPushConstantRanges[0].size > 16 && c->pPushConstantRanges[0].size <= 32 && c->pPushConstantRanges[0].stageFlags & VK_SHADER_STAGE_VERTEX_BIT)
		remember((uint64_t)*out);
	return r;
}

static uint64_t serial = 1;
static VKAPI_ATTR VkResult VKAPI_CALL l_CreateGraphicsPipelines(VkDevice d, VkPipelineCache cache, uint32_t n, const VkGraphicsPipelineCreateInfo *c, const VkAllocationCallbacks *a, VkPipeline *out) {
	if (n == 1 && known((uint64_t)c->layout)) {
		*out = (VkPipeline)(__sync_fetch_and_add(&serial, 1) << 4 | 1);      // (a real one is an address: never odd)
		__sync_fetch_and_add(&status[3], 1);
		return VK_SUCCESS;
	}
	__sync_fetch_and_add(&status[4], n);
	return next_CreateGraphicsPipelines(d, cache, n, c, a, out);
}

static VKAPI_ATTR void VKAPI_CALL l_DestroyPipeline(VkDevice d, VkPipeline p, const VkAllocationCallbacks *a) {
	if ((uint64_t)p & 1) return;
	next_DestroyPipeline(d, p, a);
}

// ---- which command buffers have a stand-in bound now
#define BUFS 4096
static struct { VkCommandBuffer cb; int skip; } bufs[BUFS];
static int *slot(VkCommandBuffer cb) {
	uint32_t i = (uint32_t)(((uint64_t)cb >> 4) * 2654435761u) % BUFS;
	while (1) {
		VkCommandBuffer was = bufs[i].cb;
		if (was == cb) return &bufs[i].skip;
		if (!was && __sync_bool_compare_and_swap(&bufs[i].cb, NULL, cb)) return &bufs[i].skip;
		if (bufs[i].cb == cb) return &bufs[i].skip;
		i = (i + 1) % BUFS;
	}
}

static VKAPI_ATTR VkResult VKAPI_CALL l_BeginCommandBuffer(VkCommandBuffer cb, const VkCommandBufferBeginInfo *i) { *slot(cb) = 0; return next_BeginCommandBuffer(cb, i); }
static VKAPI_ATTR void VKAPI_CALL l_CmdBindPipeline(VkCommandBuffer cb, VkPipelineBindPoint at, VkPipeline p) {
	if ((uint64_t)p & 1) { *slot(cb) = 1; return; }
	if (at == VK_PIPELINE_BIND_POINT_GRAPHICS) *slot(cb) = 0;
	next_CmdBindPipeline(cb, at, p);
}
static int out_(VkCommandBuffer cb) {
	if (!*slot(cb)) return 0;
	__sync_fetch_and_add(&status[1], 1);
	status[2] = status[0];
	return 1;
}
static VKAPI_ATTR void VKAPI_CALL l_CmdDraw(VkCommandBuffer cb, uint32_t a, uint32_t b, uint32_t c, uint32_t d) { if (!out_(cb)) next_CmdDraw(cb, a, b, c, d); }
static VKAPI_ATTR void VKAPI_CALL l_CmdDrawIndexed(VkCommandBuffer cb, uint32_t a, uint32_t b, uint32_t c, int32_t d, uint32_t e) { if (!out_(cb)) next_CmdDrawIndexed(cb, a, b, c, d, e); }
static VKAPI_ATTR void VKAPI_CALL l_CmdDrawIndirect(VkCommandBuffer cb, VkBuffer b, VkDeviceSize o, uint32_t n, uint32_t s) { if (!out_(cb)) next_CmdDrawIndirect(cb, b, o, n, s); }
static VKAPI_ATTR void VKAPI_CALL l_CmdDrawIndexedIndirect(VkCommandBuffer cb, VkBuffer b, VkDeviceSize o, uint32_t n, uint32_t s) { if (!out_(cb)) next_CmdDrawIndexedIndirect(cb, b, o, n, s); }
static VKAPI_ATTR void VKAPI_CALL l_CmdDrawIndirectCount(VkCommandBuffer cb, VkBuffer b, VkDeviceSize o, VkBuffer b2, VkDeviceSize o2, uint32_t n, uint32_t s) { if (!out_(cb)) next_CmdDrawIndirectCount(cb, b, o, b2, o2, n, s); }
static VKAPI_ATTR void VKAPI_CALL l_CmdDrawIndexedIndirectCount(VkCommandBuffer cb, VkBuffer b, VkDeviceSize o, VkBuffer b2, VkDeviceSize o2, uint32_t n, uint32_t s) { if (!out_(cb)) next_CmdDrawIndexedIndirectCount(cb, b, o, b2, o2, n, s); }
static VKAPI_ATTR VkResult VKAPI_CALL l_QueuePresentKHR(VkQueue q, const VkPresentInfoKHR *i) { status[0]++; return next_QueuePresentKHR(q, i); }
static VKAPI_ATTR VkResult VKAPI_CALL l_SetDebugUtilsObjectNameEXT(VkDevice d, const VkDebugUtilsObjectNameInfoEXT *i) {
	if (i->objectType == VK_OBJECT_TYPE_PIPELINE && i->objectHandle & 1) return VK_SUCCESS;
	return next_SetDebugUtilsObjectNameEXT ? next_SetDebugUtilsObjectNameEXT(d, i) : VK_SUCCESS;
}

static VKAPI_ATTR VkResult VKAPI_CALL l_CreateInstance(const VkInstanceCreateInfo *c, const VkAllocationCallbacks *a, VkInstance *out) {
	ICreate *l = (ICreate *)c->pNext;
	while (l && !(l->sType == LOADER_INSTANCE_CREATE_INFO && l->function == 0)) l = (ICreate *)l->pNext;
	if (!l) return VK_ERROR_INITIALIZATION_FAILED;
	next_gipa = l->u.link->gipa; next_gpdpa = l->u.link->gpdpa;
	l->u.link = l->u.link->pNext;
	PFN_vkCreateInstance f = (PFN_vkCreateInstance)next_gipa(NULL, "vkCreateInstance");
	VkResult r = f(c, a, out);
	if (r == VK_SUCCESS) the_instance = *out;
	const char *path = getenv("LAZY_STATUS");
	if (path && status == none) {
		int fd = open(path, O_RDWR | O_CREAT | O_TRUNC, 0644);
		if (fd >= 0 && ftruncate(fd, 64) == 0) {
			void *m = mmap(NULL, 64, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
			if (m != MAP_FAILED) status = m;
		}
		if (fd >= 0) close(fd);
	}
	return r;
}

static VKAPI_ATTR VkResult VKAPI_CALL l_CreateDevice(VkPhysicalDevice pd, const VkDeviceCreateInfo *c, const VkAllocationCallbacks *a, VkDevice *out) {
	DCreate *l = (DCreate *)c->pNext;
	while (l && !(l->sType == LOADER_DEVICE_CREATE_INFO && l->function == 0)) l = (DCreate *)l->pNext;
	if (!l) return VK_ERROR_INITIALIZATION_FAILED;
	PFN_vkGetInstanceProcAddr gipa = l->u.link->gipa;
	next_gdpa = l->u.link->gdpa;
	l->u.link = l->u.link->pNext;
	PFN_vkCreateDevice f = (PFN_vkCreateDevice)gipa(the_instance, "vkCreateDevice");
	VkResult r = f(pd, c, a, out);
	if (r != VK_SUCCESS) return r;
#define G(name) next_##name = (PFN_vk##name)next_gdpa(*out, "vk" #name)
	G(CreatePipelineLayout); G(CreateGraphicsPipelines); G(DestroyPipeline); G(CmdBindPipeline); G(CmdDraw); G(CmdDrawIndexed);
	G(CmdDrawIndirect); G(CmdDrawIndexedIndirect); G(CmdDrawIndirectCount); G(CmdDrawIndexedIndirectCount); G(QueuePresentKHR);
	G(BeginCommandBuffer);
	next_SetDebugUtilsObjectNameEXT = (PFN_vkSetDebugUtilsObjectNameEXT)next_gdpa(*out, "vkSetDebugUtilsObjectNameEXT");
	if (!next_SetDebugUtilsObjectNameEXT) next_SetDebugUtilsObjectNameEXT = (PFN_vkSetDebugUtilsObjectNameEXT)gipa(the_instance, "vkSetDebugUtilsObjectNameEXT");
	fprintf(stderr, "LAZY layer on\n");
	return r;
}

static PFN_vkVoidFunction mine(const char *n) {
#define M(name) if (!strcmp(n, "vk" #name)) return (PFN_vkVoidFunction)l_##name
	M(CreatePipelineLayout); M(CreateGraphicsPipelines); M(DestroyPipeline); M(CmdBindPipeline); M(CmdDraw); M(CmdDrawIndexed);
	M(CmdDrawIndirect); M(CmdDrawIndexedIndirect); M(CmdDrawIndirectCount); M(CmdDrawIndexedIndirectCount); M(QueuePresentKHR);
	M(BeginCommandBuffer);
	if (!strcmp(n, "vkCmdDrawIndirectCountKHR")) return (PFN_vkVoidFunction)l_CmdDrawIndirectCount;
	if (!strcmp(n, "vkCmdDrawIndexedIndirectCountKHR")) return (PFN_vkVoidFunction)l_CmdDrawIndexedIndirectCount;
	return NULL;
}

EXPORT VKAPI_ATTR PFN_vkVoidFunction VKAPI_CALL lazy_GetDeviceProcAddr(VkDevice d, const char *n) {
	if (!strcmp(n, "vkGetDeviceProcAddr")) return (PFN_vkVoidFunction)lazy_GetDeviceProcAddr;
	if (!strcmp(n, "vkSetDebugUtilsObjectNameEXT") && next_SetDebugUtilsObjectNameEXT) return (PFN_vkVoidFunction)l_SetDebugUtilsObjectNameEXT;
	PFN_vkVoidFunction f = mine(n);
	if (f && next_gdpa(d, n)) return f;
	return next_gdpa(d, n);
}

EXPORT VKAPI_ATTR PFN_vkVoidFunction VKAPI_CALL lazy_GetInstanceProcAddr(VkInstance i, const char *n) {
	if (!strcmp(n, "vkGetInstanceProcAddr")) return (PFN_vkVoidFunction)lazy_GetInstanceProcAddr;
	if (!strcmp(n, "vkGetDeviceProcAddr")) return (PFN_vkVoidFunction)lazy_GetDeviceProcAddr;
	if (!strcmp(n, "vkCreateInstance")) return (PFN_vkVoidFunction)l_CreateInstance;
	if (!strcmp(n, "vkCreateDevice")) return (PFN_vkVoidFunction)l_CreateDevice;
	if (!strcmp(n, "vkSetDebugUtilsObjectNameEXT")) return (PFN_vkVoidFunction)l_SetDebugUtilsObjectNameEXT;
	PFN_vkVoidFunction f = mine(n);
	if (f) return f;
	return next_gipa ? next_gipa(i, n) : NULL;
}

EXPORT VKAPI_ATTR PFN_vkVoidFunction VKAPI_CALL lazy_GetPhysicalDeviceProcAddr(VkInstance i, const char *n) { return next_gpdpa ? next_gpdpa(i, n) : NULL; }

EXPORT VKAPI_ATTR VkResult VKAPI_CALL vkNegotiateLoaderLayerInterfaceVersion(Negotiate *p) {
	if (p->version > 2) p->version = 2;
	p->gipa = lazy_GetInstanceProcAddr; p->gdpa = lazy_GetDeviceProcAddr; p->gpdpa = lazy_GetPhysicalDeviceProcAddr;
	return VK_SUCCESS;
}
