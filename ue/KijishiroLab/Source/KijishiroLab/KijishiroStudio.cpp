#include "KijishiroStudio.h"

#include "Animation/AnimInstance.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "DynamicRHI.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/PlayerStart.h"
#include "GroomComponent.h"
#include "HAL/IConsoleManager.h"
#include "KijishiroCat.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "RenderTimer.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "ShaderCompiler.h"
#include "UnrealClient.h"
#include "UObject/ConstructorHelpers.h"

DEFINE_LOG_CATEGORY_STATIC(LogKiji, Log, All);

AKijishiroStudio::AKijishiroStudio()
{
    RootComponent = Floor = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Floor"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Plane(TEXT("/Engine/BasicShapes/Plane"));
    Floor->SetStaticMesh(Plane.Object);
    Floor->SetWorldScale3D(FVector(1500));
    Sun = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Sun"));
    Moon = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Moon"));
    Air = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Air"));
    Sky = CreateDefaultSubobject<USkyLightComponent>(TEXT("Sky"));
    Lens = CreateDefaultSubobject<UPostProcessComponent>(TEXT("Lens"));
    for (USceneComponent* C : TArray<USceneComponent*>{Sun, Moon, Air, Sky, Lens})
    {
        C->SetupAttachment(Floor);
        C->SetMobility(EComponentMobility::Movable);
        C->SetUsingAbsoluteScale(true);
    }
    Sun->SetAtmosphereSunLight(true);
    Sun->LightSourceAngle = .5357f;
    Sun->ContactShadowLength = .02f;
    Moon->SetAtmosphereSunLight(true);
    Moon->SetAtmosphereSunLightIndex(1);
    Moon->LightSourceAngle = .6f;
    Sky->bRealTimeCapture = true;
    Lens->bUnbound = true;
}

void AKijishiroStudio::SetTime(FName Preset, float ViewYaw)
{
    // 太陽の高さ・カメラから見た方位・照度 (lux)・月 (lux)・露出 (EV の補正)
    struct FLook { float Pitch, Yaw, Sun, Moon, Ev; };
    const FLook L = Preset == "sunset" ? FLook{7, 62, 90000, 0, -11.6f}
                  : Preset == "night" ? FLook{-25, 20, 0, 2.5f, .5f}
                  : Preset == "backlight" ? FLook{17, 158, 100000, 0, -12.4f}
                  : Preset == "overcast" ? FLook{40, -60, 9000, 0, -10.9f}
                                          : FLook{52, -48, 110000, 0, -13.9f};
    // 方位は「カメラが太陽を背にする」を 0 とする
    const FRotator Aim(-L.Pitch, ViewYaw + L.Yaw, 0);
    Sun->SetWorldRotation(Aim);
    Sun->SetIntensity(L.Sun);
    Sun->SetVisibility(L.Sun > 0);
    Moon->SetWorldRotation(FRotator(-38, ViewYaw + 62, 0));
    Moon->SetIntensity(L.Moon);
    Moon->SetLightColor(FLinearColor(.62f, .76f, 1));
    Moon->SetVisibility(L.Moon > 0);
    Sky->SetIntensity(1);
    FPostProcessSettings& S = Lens->Settings;
    S.bOverride_AutoExposureMethod = S.bOverride_AutoExposureBias = S.bOverride_AutoExposureApplyPhysicalCameraExposure = true;
    S.AutoExposureMethod = AEM_Manual;
    S.AutoExposureApplyPhysicalCameraExposure = false;
    S.AutoExposureBias = L.Ev;
    S.bOverride_MotionBlurAmount = S.bOverride_VignetteIntensity = true;
    S.MotionBlurAmount = 0;
    S.VignetteIntensity = .2f;
}

AKijishiroGameMode::AKijishiroGameMode()
{
    PrimaryActorTick.bCanEverTick = true;
    PrimaryActorTick.TickGroup = TG_PostUpdateWork;
    DefaultPawnClass = nullptr;
}

void AKijishiroGameMode::BeginPlay()
{
    Super::BeginPlay();
    if (TActorIterator<AKijishiroCat> It(GetWorld()); It) Cat = *It;
    if (TActorIterator<AKijishiroStudio> It(GetWorld()); It) Studio = *It;
    if (Studio) Studio->SetTime("noon");
    FString Path, Text;
    TSharedPtr<FJsonObject> Root;
    if (FParse::Value(FCommandLine::Get(), TEXT("KijiShots="), Path))
    {
        if (!FFileHelper::LoadFileToString(Text, *Path) || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Root) || !Cat || !Studio)
        {
            UE_LOG(LogKiji, Error, TEXT("Cannot run %s (cat=%d studio=%d)"), *Path, Cat != nullptr, Studio != nullptr);
            FPlatformMisc::RequestExit(false);
            return;
        }
        Shots = Root->GetArrayField(TEXT("shots"));
        Out = FPaths::ConvertRelativePathToFull(FPaths::ProjectSavedDir(), Root->GetStringField(TEXT("out")));   // 相対なら Saved/ の下
        Eye = GetWorld()->SpawnActor<ACameraActor>();
        Eye->GetCameraComponent()->bConstrainAspectRatio = false;
        return;
    }
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (PC && Cat) { PC->Possess(Cat); PC->SetInputMode(FInputModeGameOnly()); }
}

void AKijishiroGameMode::Begin(const FJsonObject& S)
{
    const auto Num = [&S](const TCHAR* K, double D) { double V = D; S.TryGetNumberField(K, V); return V; };
    const auto Str = [&S](const TCHAR* K, const TCHAR* D) { FString V = D; S.TryGetStringField(K, V); return V; };
    const auto Vec = [&S](const TCHAR* K, FVector D)
    {
        const TArray<TSharedPtr<FJsonValue>>* A = nullptr;
        return S.TryGetArrayField(K, A) && A->Num() == 3 ? FVector((*A)[0]->AsNumber(), (*A)[1]->AsNumber(), (*A)[2]->AsNumber()) : D;
    };
    const FVector From = Vec(TEXT("cam"), FVector(70, -70, 30)), To = Vec(TEXT("look"), FVector(0, 0, 16));
    const FRotator View = (To - From).Rotation();
    Eye->SetActorLocationAndRotation(From, View);
    Eye->GetCameraComponent()->SetFieldOfView(Num(TEXT("fov"), 35));
    GetWorld()->GetFirstPlayerController()->SetViewTarget(Eye);
    const FName Time = *Str(TEXT("time"), TEXT("noon"));
    Settle = Time != LastTime ? 200 : 0;            // 光を替えた直後は、空の取り込みと Lumen が落ち着くまで長く待つ
    LastTime = Time;
    Studio->SetTime(Time, View.Yaw);
    // 被写界深度は顔の接写など、指定したときだけ
    FPostProcessSettings& P = Eye->GetCameraComponent()->PostProcessSettings;
    const double Focus = Num(TEXT("focus"), 0);
    P.bOverride_DepthOfFieldFocalDistance = P.bOverride_DepthOfFieldFstop = Focus > 0;
    P.DepthOfFieldFocalDistance = Focus;
    P.DepthOfFieldFstop = Num(TEXT("fstop"), 8);

    Cat->SetStyle(Num(TEXT("style"), 0) > 0 || Str(TEXT("style"), TEXT("")) == TEXT("painted") ? EKijiStyle::Painted : EKijiStyle::Realistic);
    Cat->ForcedLod = Num(TEXT("lod"), -1);
    Cat->FurMode = Num(TEXT("fur"), -1);
    Cat->Life = Num(TEXT("life"), 0);
    Cat->PupilOverride = Num(TEXT("pupil"), -1);
    Cat->PupilBase = Num(TEXT("pupil_base"), GetDefault<AKijishiroCat>()->PupilBase);
    Cat->BlinkHold = Num(TEXT("blink"), -1);
    Cat->Mood = EKijiMood(int32(Num(TEXT("mood"), 0)));
    Cat->SetActorHiddenInGame(Num(TEXT("cat"), 1) <= 0);
    if (Cat->bSimulateFur != Num(TEXT("sim"), 0) > 0) { Cat->bSimulateFur ^= 1; Cat->Groom->SetEnableSimulation(Cat->bSimulateFur); }
    const FString Clip = Str(TEXT("clip"), TEXT("Idle"));
    if (Num(TEXT("play"), 0) > 0) { Cat->StopClip(); Cat->PlayClip(*Clip, 0); }
    else Cat->HoldPose(*Clip, Num(TEXT("t"), 0));
    FString Command;
    if (S.TryGetStringField(TEXT("exec"), Command))
    {
        TArray<FString> Lines;
        Command.ParseIntoArray(Lines, TEXT(";"));
        for (const FString& L : Lines) GEngine->Exec(GetWorld(), *L);
    }
    // 音・視線の動作確認
    Cat->Relax();
    if (S.HasField(TEXT("sound"))) Cat->HearSound(Vec(TEXT("sound"), FVector::ZeroVector), 1);
    if (S.HasField(TEXT("gaze"))) Cat->LookAt(Vec(TEXT("gaze"), FVector::ZeroVector), 1000);
}

void AKijishiroGameMode::Report(const FJsonObject& S)
{
    const auto Stats = [](TArray<float>& V) { V.Sort(); float T = 0; for (float X : V) T += X; return FString::Printf(TEXT("%.3f/%.3f/%.3f"), T / V.Num(), V[V.Num() / 2], V[V.Num() * 95 / 100]); };
    const FIntPoint Size = GEngine->GameViewport->Viewport->GetSizeXY();
    static const auto* Pct = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
    UE_LOG(LogKiji, Display, TEXT("PERF %s %dx%d pct=%.0f n=%d screen=%.3f lod=%d strands=%d cards=%d tufts=%d | mean/median/p95 ms: gpu %s game %s render %s rhi %s frame %s"),
        *S.GetStringField(TEXT("name")), Size.X, Size.Y, Pct->GetFloat(), Gpu.Num(), Cat->ScreenSize, Cat->Lod,
        Cat->Groom->IsVisible(), Cat->Cards->IsVisible(), Cat->Tufts->IsVisible(), *Stats(Gpu), *Stats(Game), *Stats(Draw), *Stats(Rhi), *Stats(Whole));
}

void AKijishiroGameMode::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!Eye || !Shots.IsValidIndex(Index)) return;
    if (GetWorld()->GetRealTimeSeconds() > 900)     // 画面のない処理が居残らないように
    {
        UE_LOG(LogKiji, Error, TEXT("Gave up at shot %d"), Index);
        FPlatformMisc::RequestExit(false);
        return;
    }
    const FJsonObject& S = *Shots[Index]->AsObject();
    // 初めて映る材質は、シェーダーができるまで灰色の代用品で描かれる。揃うまで数えない
    if (GShaderCompilingManager && GShaderCompilingManager->IsCompiling()) { if (Frame) Frame = 1; Started = FPlatformTime::Seconds(); return; }
    if (Frame == 0)
    {
        Begin(S);
        Started = FPlatformTime::Seconds();
        Gpu.Reset(); Game.Reset(); Draw.Reset(); Rhi.Reset(); Whole.Reset();
    }
    ++Frame;
    const auto Num = [&S](const TCHAR* K, double D) { double V = D; S.TryGetNumberField(K, V); return V; };
    const double Seconds = Num(TEXT("seconds"), 0), Age = FPlatformTime::Seconds() - Started;
    bool bDone = false;
    if (Seconds > 0)                                // 計測：はじめの 2 秒は捨てる
    {
        if (Age > 2 && Frame > 60)
        {
            const float ToMs = FPlatformTime::ToMilliseconds(1);
            Gpu.Add(RHIGetGPUFrameCycles() * ToMs); Game.Add(GGameThreadTime * ToMs);
            Draw.Add(GRenderThreadTime * ToMs); Rhi.Add(GRHIThreadTime * ToMs); Whole.Add(Dt * 1000);
        }
        if (Age > Seconds + 2 && Gpu.Num() > 20) { Report(S); bDone = true; }
    }
    else                                            // 撮影：TSR と Lumen が落ち着くまで待つ
    {
        const int32 Count = Num(TEXT("count"), 1), Warm = Taken ? Num(TEXT("every"), 6) : Num(TEXT("warm"), 60) + Settle;
        if (Frame < Warm || FScreenshotRequest::IsScreenshotRequested()) return;
        const FString Name = S.GetStringField(TEXT("name")) + (Count > 1 ? FString::Printf(TEXT("_%03d"), Taken) : FString());
        FScreenshotRequest::RequestScreenshot(Out / Name + TEXT(".png"), false, false, false, FIntRect(), true);
        UE_LOG(LogKiji, Display, TEXT("SHOT %s screen=%.3f lod=%d strands=%d cards=%d tufts=%d lux=%.1f pupil=%.2f sim=%d"), *Name, Cat->ScreenSize, Cat->Lod,
            Cat->Groom->IsVisible(), Cat->Cards->IsVisible(), Cat->Tufts->IsVisible(), Cat->EstimateEyeLux(), Cat->GetPupil(), Cat->Groom->NiagaraComponents.FilterByPredicate([](const auto& N) { return N != nullptr; }).Num());
        if (Num(TEXT("dump"), 0) > 0)                // 補正シェイプの効きを Blender の値と突き合わせる
            for (const auto& [Key, Value] : Cat->GetMesh()->GetAnimInstance()->GetAnimationCurveList(EAnimCurveType::MorphTargetCurve))
                if (Value > .001f) UE_LOG(LogKiji, Display, TEXT("MORPH %s %s %.4f"), *Name, *Key.ToString(), Value);
        Frame = 1;
        bDone = ++Taken >= Count;
        if (!bDone && Num(TEXT("play"), 0) <= 0)
        {
            FString Clip = TEXT("Idle");
            S.TryGetStringField(TEXT("clip"), Clip);
            Cat->HoldPose(*Clip, Num(TEXT("t"), 0) + Taken * Num(TEXT("step"), 0));
        }
    }
    if (!bDone) return;
    Frame = Taken = 0;
    if (++Index < Shots.Num()) return;
    UE_LOG(LogKiji, Display, TEXT("DONE %d"), Index);
    UKismetSystemLibrary::QuitGame(GetWorld(), GetWorld()->GetFirstPlayerController(), EQuitPreference::Quit, false);
}
