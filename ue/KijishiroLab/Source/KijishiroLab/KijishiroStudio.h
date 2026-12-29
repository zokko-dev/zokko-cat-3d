#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/GameModeBase.h"
#include "KijishiroStudio.generated.h"

class AKijishiroCat;
class FJsonObject;

/** 撮影台：床・太陽・月・空・露出。時刻の組み合わせを 4 つ持つ */
UCLASS()
class KIJISHIROLAB_API AKijishiroStudio : public AActor
{
    GENERATED_BODY()
public:
    AKijishiroStudio();
    /** noon / sunset / night / backlight / overcast */
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void SetTime(FName Preset, float ViewYaw = 0);
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class UStaticMeshComponent> Floor;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class UDirectionalLightComponent> Sun;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<UDirectionalLightComponent> Moon;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class USkyAtmosphereComponent> Air;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class USkyLightComponent> Sky;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class UPostProcessComponent> Lens;
};

/** -KijiShots=<json> があれば、撮影と計測を順に行って終了する。なければ猫を操作できる */
UCLASS()
class KIJISHIROLAB_API AKijishiroGameMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    AKijishiroGameMode();
    virtual void BeginPlay() override;
    virtual void Tick(float Dt) override;

private:
    void Begin(const FJsonObject& Shot);
    void Report(const FJsonObject& Shot);

    TArray<TSharedPtr<class FJsonValue>> Shots;
    FString Out;
    int32 Index = 0, Frame = 0, Taken = 0, Settle = 0;
    FName LastTime;
    double Started = 0;
    TArray<float> Gpu, Game, Draw, Rhi, Whole;
    UPROPERTY() TObjectPtr<AKijishiroCat> Cat;
    UPROPERTY() TObjectPtr<AKijishiroStudio> Studio;
    UPROPERTY() TObjectPtr<class ACameraActor> Eye;
};
