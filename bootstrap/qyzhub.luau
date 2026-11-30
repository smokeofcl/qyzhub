-- QyzHub — client-side modification (tela de key + carga do hub)
-- Este arquivo fica publico no raw do GitHub. Ele NAO contem o script original.
-- O script original so e entregue por POST /api/loader/validate com key valida.
--
-- Constraints documentadas:
--   key: QYZHUB-XXXX-XXXX-XXXX, espacos removidos antes do envio
--   identity: LocalPlayer.UserId, usado nas keys vinculadas
--   endpoint: https://qyzhub.vercel.app/api/loader/validate
--   key salva em: qyzhub.key (somente se o executor tiver writefile/readfile/isfile)
--   resposta: base64, decodificada e executada com loadstring dentro de pcall
--   ordem: painel de key -> "Conectando ao servidor..." -> hub
--
-- Snippet de entrada:
--   loadstring(game:HttpGet("https://qyzhub.vercel.app/qyzhub.luau"))()

local CONFIG = {
    api = "https://qyzhub.vercel.app/api/loader/validate",
    message = "QyzHub disponivel a todo Roblox",
    key_file = "qyzhub.key",
    title = "QyzHub",
    logo_id = "rbxassetid://119118104035779",
    accent = Color3.fromRGB(255, 255, 255),
    background = Color3.fromRGB(6, 6, 6),
    surface = Color3.fromRGB(13, 13, 13),
    muted = Color3.fromRGB(130, 130, 130),
    line = Color3.fromRGB(28, 28, 28),
    danger = Color3.fromRGB(200, 90, 90),
    success = Color3.fromRGB(120, 200, 140),
}

local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")
local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")
local LocalPlayer = Players.LocalPlayer

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

local function decodeBase64(data)
    data = string.gsub(data, "[^" .. B64 .. "=]", "")
    local bits = data:gsub(".", function(x)
        if x == "=" then
            return ""
        end
        local out, index = "", B64:find(x, 1, true) - 1
        for i = 6, 1, -1 do
            out = out .. (index % 2 ^ i - index % 2 ^ (i - 1) > 0 and "1" or "0")
        end
        return out
    end)
    return (bits:gsub("%d%d%d?%d?%d?%d?%d?%d?", function(row)
        if #row < 8 then
            return ""
        end
        local byte = 0
        for i = 1, 8 do
            byte = byte + (row:sub(i, i) == "1" and 2 ^ (8 - i) or 0)
        end
        return string.char(byte)
    end))
end

local function post(url, body)
    local headers = { ["Content-Type"] = "application/json" }
    local requestFn = syn and syn.request
        or http_request
        or (http and http.request)
        or (fluxus and fluxus.request)
    if requestFn then
        return requestFn({ Url = url, Method = "POST", Body = body, Headers = headers })
    end
    if typeof(request) == "function" then
        return request({ Url = url, Method = "POST", Body = body, Headers = headers })
    end
    return HttpService:PostAsync(url, body, Enum.HttpContentType.ApplicationJson)
end

local function readStoredKey()
    if not (writefile and readfile and isfile) then
        return nil
    end
    if isfile(CONFIG.key_file) then
        local ok, value = pcall(readfile, CONFIG.key_file)
        if ok and type(value) == "string" and value ~= "" then
            return value
        end
    end
    return nil
end

local function storeKey(key)
    if not (writefile and readfile) then
        return
    end
    pcall(writefile, CONFIG.key_file, key)
end

local function validate(key, identity)
    local body = HttpService:JSONEncode({ key = key, identity = tostring(identity) })
    local ok, response = pcall(post, CONFIG.api, body)
    if not ok or not response then
        return nil, "Nao foi possivel contatar a API de keys."
    end

    local raw = response.Body or response.body
    if type(raw) ~= "string" or raw == "" then
        return nil, "Resposta vazia da API."
    end

    local decoded
    local parseOk = pcall(function()
        decoded = HttpService:JSONDecode(raw)
    end)
    if not parseOk or type(decoded) ~= "table" then
        return nil, "Resposta invalida da API."
    end
    if not decoded.ok then
        return nil, decoded.message or "Key invalida ou expirada."
    end
    if decoded.encoding ~= "base64" or type(decoded.script) ~= "string" then
        return nil, "Formato de script invalido."
    end
    return decoded
end

local function runPayload(decoded)
    local source = decodeBase64(decoded.script)
    local chunk, err = loadstring(source)
    if not chunk then
        return false, "Falha ao carregar versao " .. tostring(decoded.version) .. ": " .. tostring(err)
    end
    local ok, runErr = pcall(chunk)
    if not ok then
        return false, "Erro ao executar: " .. tostring(runErr)
    end
    return true
end

local function makeDraggable(frame)
    local dragging, dragStart, startPos = false, nil, nil
    frame.InputBegan:Connect(function(input)
        if input.UserInputType == Enum.UserInputType.MouseButton1
            or input.UserInputType == Enum.UserInputType.Touch then
            dragging = true
            dragStart = input.Position
            startPos = frame.Position
            input.Changed:Connect(function()
                if input.UserInputState == Enum.UserInputState.End then
                    dragging = false
                end
            end)
        end
    end)
    UserInputService.InputChanged:Connect(function(input)
        if not dragging then
            return
        end
        if input.UserInputType == Enum.UserInputType.MouseMovement
            or input.UserInputType == Enum.UserInputType.Touch then
            local delta = input.Position - dragStart
            frame.Position = UDim2.new(
                startPos.X.Scale,
                startPos.X.Offset + delta.X,
                startPos.Y.Scale,
                startPos.Y.Offset + delta.Y
            )
        end
    end)
end

local function makeRound(parent, radius)
    local corner = Instance.new("UICorner")
    corner.CornerRadius = UDim.new(0, radius)
    corner.Parent = parent
    return corner
end

local function makeStroke(parent, color, thickness)
    local stroke = Instance.new("UIStroke")
    stroke.Color = color
    stroke.Thickness = thickness or 1
    stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
    stroke.Parent = parent
    return stroke
end

local function makeLogo(parent, size, position)
    local image = Instance.new("ImageLabel")
    image.Name = "Logo"
    image.Size = UDim2.fromOffset(size, size)
    image.Position = position
    image.BackgroundTransparency = 1
    image.Image = CONFIG.logo_id
    image.ImageColor3 = Color3.fromRGB(255, 255, 255)
    image.ScaleType = Enum.ScaleType.Fit
    image.Parent = parent
    makeRound(image, math.floor(size * 0.18))
    return image
end

local function makeLabel(parent, props)
    local label = Instance.new("TextLabel")
    label.BackgroundTransparency = 1
    label.Font = props.font or Enum.Font.Gotham
    label.TextSize = props.size
    label.TextColor3 = props.color or CONFIG.accent
    label.TextXAlignment = props.align or Enum.TextXAlignment.Left
    label.TextYAlignment = props.valign or Enum.TextYAlignment.Center
    label.Text = props.text or ""
    label.TextWrapped = props.wrap or false
    label.Size = props.size2 or UDim2.fromScale(1, 1)
    if props.position then
        label.Position = props.position
    end
    if props.name then
        label.Name = props.name
    end
    label.Parent = parent
    return label
end

-- Monta a interface inteira: cabecalho com logo, campo com logo, botao, status
-- e um painel de confirmacao com logo. Tudo em um unico ScreenGui.
local function makeGui()
    local existing = LocalPlayer:FindFirstChild("QyzHubKeyGui")
    if existing then
        existing:Destroy()
    end

    local gui = Instance.new("ScreenGui")
    gui.Name = "QyzHubKeyGui"
    gui.ResetOnSpawn = false
    gui.IgnoreGuiInset = true
    gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    gui.DisplayOrder = 999
    gui.Parent = LocalPlayer:WaitForChild("PlayerGui")

    -- Painel principal
    local card = Instance.new("Frame")
    card.Name = "Panel"
    card.Size = UDim2.fromOffset(520, 370)
    card.Position = UDim2.fromScale(0.5, 0.5)
    card.AnchorPoint = Vector2.new(0.5, 0.5)
    card.BackgroundColor3 = CONFIG.background
    card.BorderSizePixel = 0
    card.Active = true
    card.Parent = gui
    makeRound(card, 16)
    makeStroke(card, CONFIG.line, 1)
    makeDraggable(card)

    -- Faixa de topo com a logo do painel
    local header = Instance.new("Frame")
    header.Name = "Header"
    header.Size = UDim2.new(1, 0, 0, 96)
    header.BackgroundColor3 = CONFIG.surface
    header.BorderSizePixel = 0
    header.Parent = card
    makeRound(header, 16)
    do
        local fix = Instance.new("Frame")
        fix.Size = UDim2.new(1, 0, 0, 16)
        fix.Position = UDim2.new(0, 0, 1, -16)
        fix.BackgroundColor3 = CONFIG.surface
        fix.BorderSizePixel = 0
        fix.Parent = header
    end

    makeLogo(header, 60, UDim2.fromOffset(24, 18))

    makeLabel(header, {
        name = "Title",
        text = CONFIG.title,
        font = Enum.Font.GothamBold,
        size = 32,
        position = UDim2.fromOffset(100, 18),
        size2 = UDim2.new(1, -124, 0, 38),
    })

    makeLabel(header, {
        name = "Subtitle",
        text = "Insira sua key para continuar",
        size = 18,
        color = CONFIG.muted,
        position = UDim2.fromOffset(100, 54),
        size2 = UDim2.new(1, -124, 0, 26),
    })

    -- Campo da key com o logo tambem na area da key
    local inputFrame = Instance.new("Frame")
    inputFrame.Name = "KeyField"
    inputFrame.Size = UDim2.new(1, -48, 0, 58)
    inputFrame.Position = UDim2.fromOffset(24, 120)
    inputFrame.BackgroundColor3 = CONFIG.surface
    inputFrame.BorderSizePixel = 0
    inputFrame.Parent = card
    makeRound(inputFrame, 12)
    local inputStroke = makeStroke(inputFrame, CONFIG.line, 1)

    local fieldLogo = makeLogo(inputFrame, 32, UDim2.fromOffset(14, 13))
    local fieldSeparator = Instance.new("Frame")
    fieldSeparator.Size = UDim2.new(0, 1, 1, -24)
    fieldSeparator.Position = UDim2.fromOffset(56, 12)
    fieldSeparator.BackgroundColor3 = CONFIG.line
    fieldSeparator.BorderSizePixel = 0
    fieldSeparator.Parent = inputFrame

    local input = Instance.new("TextBox")
    input.Name = "KeyInput"
    input.Size = UDim2.new(1, -86, 1, 0)
    input.Position = UDim2.fromOffset(72, 0)
    input.BackgroundTransparency = 1
    input.Font = Enum.Font.Gotham
    input.TextSize = 19
    input.TextColor3 = CONFIG.accent
    input.PlaceholderText = "QYZHUB-XXXX-XXXX-XXXX"
    input.PlaceholderColor3 = Color3.fromRGB(90, 90, 90)
    input.TextXAlignment = Enum.TextXAlignment.Left
    input.ClearTextOnFocus = false
    input.Text = ""
    input.Parent = inputFrame

    input.Focused:Connect(function()
        TweenService:Create(inputStroke, TweenInfo.new(0.15), {
            Color = Color3.fromRGB(90, 90, 90),
        }):Play()
    end)
    input.FocusLost:Connect(function()
        TweenService:Create(inputStroke, TweenInfo.new(0.15), {
            Color = CONFIG.line,
        }):Play()
    end)

    local button = Instance.new("TextButton")
    button.Name = "Activate"
    button.Size = UDim2.new(1, -48, 0, 56)
    button.Position = UDim2.fromOffset(24, 192)
    button.BackgroundColor3 = CONFIG.accent
    button.BorderSizePixel = 0
    button.AutoButtonColor = false
    button.Font = Enum.Font.GothamBold
    button.TextSize = 19
    button.TextColor3 = CONFIG.background
    button.Text = "Ativar"
    button.Parent = card
    makeRound(button, 12)

    local status = makeLabel(card, {
        name = "Status",
        text = "",
        size = 17,
        color = CONFIG.muted,
        position = UDim2.fromOffset(24, 262),
        size2 = UDim2.new(1, -48, 0, 30),
    })

    local footer = makeLabel(card, {
        name = "Footer",
        text = CONFIG.message,
        size = 15,
        color = Color3.fromRGB(80, 80, 80),
        position = UDim2.fromOffset(24, 308),
        size2 = UDim2.new(1, -48, 0, 26),
    })

    -- Painel de confirmacao (logo + versao), mostrado apos a key ser aceita
    local done = Instance.new("Frame")
    done.Name = "Connected"
    done.Size = UDim2.fromOffset(520, 250)
    done.Position = UDim2.fromScale(0.5, 0.5)
    done.AnchorPoint = Vector2.new(0.5, 0.5)
    done.BackgroundColor3 = CONFIG.background
    done.BorderSizePixel = 0
    done.Visible = false
    done.ZIndex = 5
    done.Parent = gui
    makeRound(done, 16)
    makeStroke(done, CONFIG.line, 1)

    local doneHeader = Instance.new("Frame")
    doneHeader.Size = UDim2.new(1, 0, 0, 96)
    doneHeader.BackgroundColor3 = CONFIG.surface
    doneHeader.BorderSizePixel = 0
    doneHeader.ZIndex = 5
    doneHeader.Parent = done
    makeRound(doneHeader, 16)
    do
        local fix = Instance.new("Frame")
        fix.Size = UDim2.new(1, 0, 0, 16)
        fix.Position = UDim2.new(0, 0, 1, -16)
        fix.BackgroundColor3 = CONFIG.surface
        fix.BorderSizePixel = 0
        fix.ZIndex = 5
        fix.Parent = doneHeader
    end

    local doneLogo = makeLogo(doneHeader, 60, UDim2.fromOffset(24, 18))
    doneLogo.ZIndex = 6

    local doneTitle = makeLabel(doneHeader, {
        text = CONFIG.title,
        font = Enum.Font.GothamBold,
        size = 32,
        position = UDim2.fromOffset(100, 18),
        size2 = UDim2.new(1, -124, 0, 38),
    })
    doneTitle.ZIndex = 6

    local doneSubtitle = makeLabel(doneHeader, {
        text = "Conectado",
        size = 18,
        color = CONFIG.success,
        position = UDim2.fromOffset(100, 54),
        size2 = UDim2.new(1, -124, 0, 26),
    })
    doneSubtitle.ZIndex = 6

    local doneInfo = makeLabel(done, {
        text = "",
        size = 18,
        color = CONFIG.muted,
        position = UDim2.fromOffset(24, 116),
        size2 = UDim2.new(1, -48, 0, 70),
        wrap = true,
        valign = Enum.TextYAlignment.Top,
    })
    doneInfo.ZIndex = 6

    local doneClose = Instance.new("TextButton")
    doneClose.Size = UDim2.new(1, -48, 0, 46)
    doneClose.Position = UDim2.new(0, 24, 1, -70)
    doneClose.BackgroundColor3 = CONFIG.surface
    doneClose.BorderSizePixel = 0
    doneClose.Font = Enum.Font.GothamBold
    doneClose.TextSize = 17
    doneClose.TextColor3 = CONFIG.accent
    doneClose.Text = "Fechar"
    doneClose.ZIndex = 6
    doneClose.Parent = done
    makeRound(doneClose, 10)
    makeStroke(doneClose, CONFIG.line, 1)
    doneClose.MouseButton1Click:Connect(function()
        gui:Destroy()
    end)

    card.BackgroundTransparency = 1
    header.BackgroundTransparency = 1
    inputFrame.BackgroundTransparency = 1
    TweenService:Create(card, TweenInfo.new(0.35, Enum.EasingStyle.Quad), {
        BackgroundTransparency = 0,
    }):Play()
    TweenService:Create(header, TweenInfo.new(0.35, Enum.EasingStyle.Quad), {
        BackgroundTransparency = 0,
    }):Play()
    TweenService:Create(inputFrame, TweenInfo.new(0.35, Enum.EasingStyle.Quad), {
        BackgroundTransparency = 0,
    }):Play()

    return {
        gui = gui,
        card = card,
        input = input,
        button = button,
        status = status,
        footer = footer,
        done = done,
        doneInfo = doneInfo,
    }
end

local function fail(message)
    warn(CONFIG.message .. " | " .. tostring(message))
end

local function attempt(key, silent)
    local identity = LocalPlayer and LocalPlayer.UserId or 0
    local decoded, err = validate(key, identity)
    if not decoded then
        if not silent then
            fail(err)
        end
        return false, err
    end
    local ok, runErr = runPayload(decoded)
    if not ok then
        fail(runErr)
        return false, runErr
    end
    storeKey(key)
    print(CONFIG.message .. " [versao " .. tostring(decoded.version) .. "]")
    return true, decoded
end

local stored = readStoredKey()
if stored then
    local ok = attempt(stored, true)
    if ok then
        return
    end
end

local ui = makeGui()
local busy = false

local function setStatus(text, color)
    ui.status.Text = text
    ui.status.TextColor3 = color or CONFIG.muted
end

local function submit()
    if busy then
        return
    end
    local key = tostring(ui.input.Text or ""):gsub("%s+", "")
    if key == "" then
        setStatus("Digite uma key.", CONFIG.danger)
        return
    end

    busy = true
    ui.button.Text = "Validando..."
    ui.button.Active = false
    setStatus("Conectando ao servidor...", CONFIG.muted)

    local ok, decoded = attempt(key, false)
    busy = false
    ui.button.Text = "Ativar"
    ui.button.Active = true

    if ok then
        setStatus("Ativado.", CONFIG.success)
        ui.card.Visible = false
        ui.done.Visible = true
        ui.doneInfo.Text = string.format(
            "Key aceita.\nVersao %s carregada.\n%s",
            tostring(decoded and decoded.version or "-"),
            CONFIG.message
        )
        ui.footer.Text = CONFIG.message
        task.delay(6, function()
            if ui.gui.Parent then
                ui.gui:Destroy()
            end
        end)
    else
        setStatus("Key recusada.", CONFIG.danger)
    end
end

ui.button.MouseButton1Click:Connect(submit)

ui.input.FocusLost:Connect(function(enterPressed)
    if enterPressed then
        submit()
    end
end)

-- Atalho para fechar
UserInputService.InputBegan:Connect(function(input, processed)
    if processed then
        return
    end
    if input.KeyCode == Enum.KeyCode.Escape and ui.gui.Parent then
        ui.gui:Destroy()
    end
end)
