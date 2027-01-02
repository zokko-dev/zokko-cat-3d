#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "Engine/DataAsset.h"
#include "GameFramework/Character.h"
#include "KijishiroCat.generated.h"

class UAnimSequence;
class UGroomAsset;
class UGroomBindingAsset;
class UGroomComponent;

UENUM(BlueprintType)
enum class EKijiMood : uint8 { Calm, Alert, Irritated, Friendly };

/** 画風。骨・動き・当たりは共通で、見た目だけが替わる */
UENUM(BlueprintType)
enum class EKijiStyle : uint8 { Realistic UMETA(DisplayName="写実"), Painted UMETA(DisplayName="絵画調") };
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FKijiStyleChanged, EKijiStyle, Style);

/** 1 本のクリップ。Speed は足が滑らない移動速度 (cm/s)、Life は待機の微動を重ねる量 */
USTRUCT(BlueprintType)
struct FKijiClip
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TObjectPtr<UAnimSequence> Sequence;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float Speed = 0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") bool bLoop = false;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float Life = 1;
};

/** 補正シェイプ 1 つ。x = Σ(骨の局所回転の軸まわりの角度) ÷ Σ|全開の角度| とし、
 *  効き = clamp((x-A0)/(A1-A0))^Power。B1>B0 なら、x が B0→B1 へ進むにつれて次の段へ渡して 0 に戻る */
USTRUCT(BlueprintType)
struct FKijiFix
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") FName Morph;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TArray<FName> Bones;
    /** Blender の骨の局所軸（X=曲げ伸ばし, Y=ねじり, Z=左右）に全開の角度（符号つき）を入れたもの */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TArray<FVector> Full;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float A0 = 0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float A1 = 1;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float B0 = 0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float B1 = 0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float Power = 1;
    /** true なら、骨ごとの曲がり具合（0-1）の積で効かせる（股と膝が同時に深く曲がるときだけの差分など） */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") bool bProduct = false;
};

/** 取り込んだアセット一式。Tools/import_all.py が作る。C++ はこれだけを参照する */
UCLASS(BlueprintType)
class KIJISHIROLAB_API UKijishiroSet : public UPrimaryDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TObjectPtr<USkeletalMesh> Body;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TObjectPtr<USkeletalMesh> Cards;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TObjectPtr<UGroomAsset> Groom;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TObjectPtr<UGroomBindingAsset> Binding;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TMap<FName, FKijiClip> Clips;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TArray<FKijiFix> Fixes;
    /** 遅い順の歩法。先頭は静止 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") TArray<FName> Gaits = {"Idle", "Walk", "Trot", "Run"};
    /** LOD1〜3 に替わる画面占有率。骨メッシュの設定と同じ値 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") FVector LodSizes = FVector(.42, .20, .08);
    /** 左まぶたの回転軸（部品空間 +X 前・+Y 右・+Z 上。正の角度で上まぶたが閉じる）と、閉じ切る角度（上・下） */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") FVector LidAxisL = FVector(.274, .925, -.265);
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") FVector2D LidDegrees = FVector2D(54, 21);
    /** 耳を外へ向ける最大の角度。付け根の皮膚が伸びない範囲 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float EarTurn = 50;
    /** 絵画調の毛束と、体のスロット名ごとの材質。ソフト参照なので、写実のままなら読み込まれない */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Painted") TSoftObjectPtr<USkeletalMesh> Tufts;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Painted") TMap<FName, TSoftObjectPtr<class UMaterialInterface>> Paint;
    /** 絵画調で頭と目（まぶたも）を大きくする倍率。目は頭の倍率に重なる */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Painted") float HeadScale = 1.07f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Painted") float EyeScale = 1.08f;
    /** 陰を浮かせる割合。0 で普通の陰、大きいほど陰が明るく平らになる。日なたの明るさは変わらない */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Painted", meta=(ClampMin=0, ClampMax=1)) float ShadeLift = .14f;
    /** 口や前足が物・顔に触れる動き。触れる位置がずれないよう、この間は頭を元の大きさへ戻す */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Painted") TArray<FName> TrueHead = {"Eat", "Drink", "Sniff", "Groom_Paw", "Wash_Face", "Groom_Body", "Groom_Leg", "Scratch_Ear", "Roll_Over", "Sleep_Side", "Sleep_Side_In", "Sleep_Side_Out", "Belly_Flop", "Belly_In", "Belly_Up", "Belly_Swat", "Belly_Out"};
};

/** 骨 1 本に足す回転。Axis は静止姿勢の部品空間で表す */
struct FKijiTwist { FName Bone; FVector Axis; float Degrees; };

/** ゲームスレッドで決めた姿勢の指示。アニメーションのワーカーはこれだけを読む */
struct FKijiPose
{
    const UAnimSequence *A = nullptr, *B = nullptr, *Action = nullptr, *PrevAction = nullptr;
    float TimeA = 0, TimeB = 0, Mix = 0, ActionTime = 0, ActionWeight = 0, PrevTime = 0, PrevWeight = 0;
    bool bActionLoop = false;
    float Breath = 0, Life = 1;
    float Head = 1, Eye = 1;                       // 絵画調の頭と目の倍率。写実では 1
    const class UKijishiroSet* Set = nullptr;
    TArray<FKijiTwist, TInlineAllocator<48>> Twists;
};

UCLASS(Transient)
class KIJISHIROLAB_API UKijishiroAnim : public UAnimInstance
{
    GENERATED_BODY()
protected:
    virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;
    virtual void DestroyAnimInstanceProxy(FAnimInstanceProxy* Proxy) override;
};

UCLASS()
class KIJISHIROLAB_API AKijishiroCat : public ACharacter
{
    GENERATED_BODY()
public:
    AKijishiroCat();

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<UKijishiroSet> Set;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<USkeletalMeshComponent> Cards;
    /** 絵画調の毛束。写実では何も入れない */
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<USkeletalMeshComponent> Tufts;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<UGroomComponent> Groom;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class USpringArmComponent> Boom;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kijishiro") TObjectPtr<class UCameraComponent> Camera;

    /** 画風。詳細パネルか SetStyle、操作中は T キーで切り替える */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, BlueprintSetter=SetStyle, Category="Kijishiro") EKijiStyle Style = EKijiStyle::Realistic;
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void SetStyle(EKijiStyle NewStyle);
    UPROPERTY(BlueprintAssignable, Category="Kijishiro") FKijiStyleChanged OnStyleChanged;

    /** 黒目の大きさ 0〜1。自動のとき、いちばん明るい所での瞳孔の開き。暗さと興奮の分は、ここから 1 へ向けて開く。0 = 本物と同じで、日なたでは細い縦線 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Eyes", meta=(ClampMin=0, ClampMax=1)) float PupilBase = .45f;
    /** 0〜1 で瞳孔を固定する。負なら目元の明るさから自動 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Eyes") float PupilOverride = -1;
    /** 照明が実際の lux で組まれていない場合の換算（太陽を 10 で組むなら 10000） */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Eyes") float LuxScale = 1;
    /** 0 以上なら推定をやめてこの照度 (lux) を使う */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro|Eyes") float LuxOverride = -1;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") EKijiMood Mood = EKijiMood::Calm;
    /** 待機の微動の強さ。0 で止まる */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") float Life = 1;
    /** 毛の表示。-1 自動、0 なし、1 ストランド、2 カード */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") int32 FurMode = -1;
    /** -1 自動。0〜3 で段階を固定 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") int32 ForcedLod = -1;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kijishiro") bool bSimulateFur = false;

    /** 音のした場所。近い耳から向き、大きければ頭も向く */
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void HearSound(FVector Where, float Loudness = 1);
    /** 見る場所。Seconds が過ぎると自分で見回す */
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void LookAt(FVector Where, float Seconds = 3);
    UFUNCTION(BlueprintCallable, Category="Kijishiro") bool PlayClip(FName Name, float BlendIn = .18f);
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void StopClip();
    /** 確認用：クリップの決まった時刻で止める */
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void HoldPose(FName Name, float Seconds);
    /** 目元の照度の推定 (lux) */
    UFUNCTION(BlueprintCallable, Category="Kijishiro") float EstimateEyeLux() const;
    UFUNCTION(BlueprintPure, Category="Kijishiro") float GetPupil() const { return Pupil; }

    /** 視線・耳・気分をいまの刺激から解放する */
    UFUNCTION(BlueprintCallable, Category="Kijishiro") void Relax();

    const FKijiPose& GetPose() const { return Pose; }
    float ScreenSize = 1;
    int32 Lod = 0;
    /** 確認用：まばたきを 0〜1 で固定。負なら自動 */
    float BlinkHold = -1;

    virtual void OnConstruction(const FTransform& Transform) override;
    virtual void BeginPlay() override;
    virtual void Tick(float Dt) override;

private:
    void ApplySet();
    void Move(float Dt);
    void Animate(float Dt);
    void Live(float Dt);
    void Dilate(float Dt);
    void SwitchLod(float Dt);
    void ApplyStyle();
    void PaintLight(float Dt);
    void Twist(FName Bone, FVector Axis, float Degrees);
    void Pair(const TCHAR* Bone, FVector AxisL, float L, float R);
    FVector2D AimAt(FVector Where) const;
    bool Morph(FName Name, float Value);

    UPROPERTY(Transient) TMap<FName, bool> Morphs;
    FKijiPose Pose;
    FRandomStream Dice{20261228};
    FName ActionName;
    bool bHeld = false, bStopping = false;
    float Phase = 0, Clock = 0, Speed = 0;
    // 待機の微動。同時に始まらないよう、次の動きは Quiet を過ぎてから選ぶ
    float Quiet = 0, NextBlink = 4, BlinkAt = -9, BlinkLength = .3f, BlinkDepth = 1, NextGaze = 1, GazeUntil = -1;
    bool bSlowBlink = false;
    /** 歩きながら、気になるほうへ短く顔を向ける（ちら見）。目と耳が先、頭が少し遅れる */
    float NextGlance = 3, GlanceAt = -9, GlanceUntil = -9;
    FVector2D Glance = FVector2D::ZeroVector;
    float NextTurn[2] = {1.5f, 2.5f}, NextFlick = 5, FlickAt[2] = {-9, -9}, HearAt = -9, HearUntil = -9, HeardLoud = 0;
    float BreathPhase = 0, Effort = 0, TailPhase = 0, TailGain = .4f, TailWant = .4f, NextTail = 2, MoodBlend = 0;
    FVector Focus = FVector::ZeroVector, Heard = FVector::ZeroVector;
    FVector2D Gaze = FVector2D::ZeroVector, GazeWant = FVector2D::ZeroVector, Head = FVector2D::ZeroVector, HeadWant = FVector2D::ZeroVector;
    FVector2D Ear[2] = {FVector2D::ZeroVector, FVector2D::ZeroVector}, EarWant[2] = {FVector2D::ZeroVector, FVector2D::ZeroVector};
    float Pupil = .4f, Lux = 1000, NextLux = 0;
    float Thick = 1;
    int32 ThickStep = 5;
    bool bStrands = false;
    // 絵画調
    bool bPainted = false;
    float NextKey = 0, KeyOpen = 1, KeyOpenWant = 1, HeadGrow = 1;
    FVector ToKey = FVector::ZeroVector;
    FLinearColor KeyLight = FLinearColor::Black, SkyFill = FLinearColor::Black;
    UPROPERTY(Transient) TArray<TObjectPtr<class UMaterialInterface>> Before;     // 替える前の上書き材質
    UPROPERTY(Transient) TArray<TObjectPtr<UObject>> Loaded;                       // 切り替え直したときに読み直さない
};
