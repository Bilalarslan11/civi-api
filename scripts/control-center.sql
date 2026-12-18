-- Optional migration in the existing application database. No existing game table is modified.
IF OBJECT_ID('dbo.ControlReport', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ControlReport (
        SourceId nvarchar(64) NOT NULL PRIMARY KEY,
        Status nvarchar(16) NOT NULL CHECK (Status IN ('ok','quiet','action','blocked')),
        ObservedAt datetime2(3) NOT NULL,
        Summary nvarchar(2000) NOT NULL,
        Action nvarchar(500) NULL
    );
END;
