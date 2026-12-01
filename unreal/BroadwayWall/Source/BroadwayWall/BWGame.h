// The Phase 1 shell: an RTS camera over the city, click a building to name it.
//
//   WASD / arrows   pan          Q / E         rotate
//   mouse wheel     zoom         right-drag    orbit
//   left click      select a parcel (its card shows top left)
//   1 / 2 / 3       strategy / drone flyover / street-level walk
//
// Command line:
//   -City=<path>      a bw-city/1 file (default: Data/city-1-metro.json)
//   -Shots=<dir>      fly a fixed set of cameras, save a PNG at each, then quit
//   -Play             the real game: the web desks over the 3D city (PlayHost.h)
//   -Sim=<ws://...>   drive the city from the engine sidecar (unreal/sim-server):
//                     autoplay -Years=N (default 20); with -Shots, capture the
//                     skyline at years 0, 5, 10, 20 from one camera
#pragma once

#include "GameFramework/GameModeBase.h"
#include "GameFramework/HUD.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Camera/CameraComponent.h"
#include "Styling/SlateBrush.h"
#include "Widgets/Layout/SConstraintCanvas.h"
#include "BWGame.generated.h"

class ACityBuilder;
class SWebBrowser;
class UBWBridge;
class IWebSocket;
class UCameraComponent;
class UAudioComponent;
struct FBWParcel;

/** A camera that can put its subject anywhere on screen (the Build desk's model
 *  sits in a box beside the desk's controls, not in the middle of the window). */
UCLASS()
class UBWCameraComponent : public UCameraComponent
{
	GENERATED_BODY()
public:
	/** Where the view's centre lands, in normalised device units (0,0 the middle). */
	FVector2D Offset = FVector2D::ZeroVector;
	virtual void GetCameraView(float DeltaTime, FMinimalViewInfo& DesiredView) override
	{
		Super::GetCameraView(DeltaTime, DesiredView);
		DesiredView.OffCenterProjectionOffset = Offset;
	}
};

UCLASS()
class ABWCameraPawn : public APawn
{
	GENERATED_BODY()
public:
	ABWCameraPawn();
	virtual void Tick(float Dt) override;

	/** Ground point the camera looks at, and how it looks at it. */
	FVector Focus = FVector::ZeroVector;
	double Yaw = 0, Pitch = -45, Distance = 150000;
	double MinDistance = 3000, MaxDistance = 2500000;   // 25 km: the region expansion is 10 km across

	/** Phase 4 camera modes: 1 strategy (orbit a focus), 2 drone (a slow circling
	 *  flyover), 3 street (eye height, walk with WASD, look with right-drag). */
	enum class EMode : uint8 { Strategy, Drone, Street };
	EMode Mode = EMode::Strategy;
	void SetMode(EMode M);
	double DroneT = 0;

	void Pan(const FVector2D& Dir, double Dt);
	void Zoom(double Steps);
	void SetView(const FVector& InFocus, double InYaw, double InPitch, double InDistance);

	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UBWCameraComponent> Camera;

	/** The Build desk's model box, as fractions of the window (x, y, w, h); w <= 0 when the desk is closed. */
	FVector4 DeskRect = FVector4(0, 0, 0, 0);
	double DeskYaw = 30, DeskSpin = 1, DeskHeld = 0;
	/** The desk camera's tilt, dragged up and down (degrees below level; 0 = the default for the zoom). */
	double DeskPitch = 0;
	/** -KitZoom=F: the style renders move in to F of the framing distance, looking at the lower floors (a close-up of the texture) */
	double DeskZoom = 1;
	/** The view to go back to when the desk closes (only when the desk moved the main camera). */
	FVector SavedFocus = FVector::ZeroVector;
	double SavedYaw = 0, SavedPitch = -45, SavedDistance = 150000;
	bool bSavedView = false;
	void SetDeskRect(const FVector4& R);
	/**
	 * THE DESK'S MODEL IS DRAWN OFF TO THE SIDE. A second camera on the scheme
	 * renders into DeskTarget, which the game mode shows in the desk's box under
	 * the page; the main camera, and so the city behind the page, stays exactly
	 * where the player left it (owner, Oct 2026: opening Design changed the
	 * background). -KitThumbs frames the main camera instead (bDeskOnMain): its
	 * thumbnails are window shots.
	 */
	UPROPERTY()
	TObjectPtr<class USceneCaptureComponent2D> DeskCapture;
	UPROPERTY()
	TObjectPtr<class UTextureRenderTarget2D> DeskTarget;
	bool bDeskOnMain = false;
	/** The box's size in pixels, for the render target. */
	FIntPoint DeskPx = FIntPoint(0, 0);

	/** Phase 4 sound: a city bed that crossfades from street wash to high air with
	 *  altitude, and a jackhammer that sits on the nearest site going up. */
	UPROPERTY()
	TObjectPtr<UAudioComponent> StreetBed;
	UPROPERTY()
	TObjectPtr<UAudioComponent> AirBed;
	UPROPERTY()
	TObjectPtr<UAudioComponent> Site;
	virtual void BeginPlay() override;
};

UCLASS()
class ABWPlayerController : public APlayerController
{
	GENERATED_BODY()
public:
	ABWPlayerController();
	virtual void PlayerTick(float Dt) override;

	/** Select whatever parcel is under this screen point; returns it or null. */
	const FBWParcel* PickAt(const FVector2D& ScreenPos);
	void Select(const FBWParcel* P);

	const FBWParcel* Selected = nullptr;
	TWeakObjectPtr<ACityBuilder> City;

	/** Play mode: the page owns the mouse and keyboard and forwards them here. */
	TSet<FString> PageKeys;
	/** Phase 5 map HUD: the lot under the pointer (page-forwarded in play mode), refreshed ~10x a second. */
	const FBWParcel* Hovered = nullptr;
	FVector2D HoverPx = FVector2D(-1, -1);
	double PageHoverAge = 1e9;
	/** The hover card's four numbers for one lot, from the page (map/hoverCard.ts hoverBasics). */
	FString HoverAsked, InfoBbl;
	/** The building's asset class as the page words it ("Office", "Apartments + Retail", "Vacant land"). */
	FString InfoClass;
	double InfoAppraised = 0, InfoAcres = 0;
	int32 InfoDemand = -1;
	int32 InfoOcc = -1, InfoBldgSf = 0;
	double HoverClock = 0;
	void PageInput(const FString& Type, double X, double Y, double Dx, double Dy, double Wheel, const FString& Key);
	/** Called when the player picks a lot in 3D (play mode tells the page). */
	TFunction<void(const FBWParcel*)> OnPicked;
	/** Select without telling anyone (the page asked for it). */
	void ShowSelected(const FBWParcel* P);
	/** A new city replaced the old: drop the hover, carry the selection over by its BBL (the old pointers point into a destroyed table). */
	void RebindCity(class ACityBuilder* NewCity, const FString& SelectedBbl);
	/** Drop any selection or hover that does not point into the current city's parcels. */
	void DropStale();
};

UCLASS()
class ABWHUD : public AHUD
{
	GENERATED_BODY()
public:
	virtual void DrawHUD() override;
};

UCLASS()
class ABWGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	ABWGameMode();
	virtual void BeginPlay() override;

	UPROPERTY()
	TObjectPtr<ACityBuilder> City;

	/** Live economy state for the HUD. */
	int32 SimMonth = -1, SimYear = 0;
	/** Running the game (the page drives it), not a city tool. */
	bool bPlayMode = false;
	FString SimPhase;
	int32 SimFrames = 0;

	// play mode: the page's calls, via UBWBridge
	void OnPageCity(const FString& Json);
	void OnPageView(const FString& Json);
	void OnPageSelect(const FString& Bbl);
	void OnPageInput(const FString& Json);

	/** The sun follows the game calendar: low and cool in winter, high and warm in summer. */
	void SetSeason(int32 Month);

private:
	UPROPERTY()
	TObjectPtr<class ADirectionalLight> Sun;
	UPROPERTY()
	TObjectPtr<class USkyLightComponent> SkyLight;
	UPROPERTY()
	TObjectPtr<class UMaterialInstanceDynamic> CloudMat;
	UPROPERTY()
	TObjectPtr<class APostProcessVolume> Post;
	UPROPERTY()
	TObjectPtr<class AExponentialHeightFog> Fog;
	UPROPERTY()
	TObjectPtr<class USkyAtmosphereComponent> Atmosphere;
	/** The game month the sky was last set for, and its weather (for the HUD). */
	int32 SkyMonth = -1;
	FString Weather;
	// not StartPlay: that name is AGameModeBase's own virtual (it begins play)
	void StartPlayHost();
	TSharedPtr<SWebBrowser> Browser;
	/** The Build desk's model (the pawn's DeskTarget), laid under the page in the desk's box. */
	TSharedPtr<class SConstraintCanvas> DeskCanvas;
	TSharedPtr<class SImage> DeskImage;
	SConstraintCanvas::FSlot* DeskSlot = nullptr;
	FSlateBrush DeskBrush;
	void PlaceDeskModel(const FVector4& R);
public:
	/** Run a line of script in the page (the hover card asks it for a lot's numbers). */
	void PageJs(const FString& Js);
private:
	UPROPERTY()
	TObjectPtr<UBWBridge> Bridge;
	void SpawnSky();
	void StartSim(const FString& Url);
	void OnSimMessage(const FString& Msg);
	TSharedPtr<IWebSocket> Sim;
	int32 SimYears = 20;
	FString ShotDir;
	double SimStarted = 0;
	void RunShots(const FString& Dir);
	void SaveWindowShot(const FString& Path);
};
